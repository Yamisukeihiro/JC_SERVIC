import {
  columnIndexToLetters,
  type ExcelCellTone,
  type ExcelRowSpec,
  type ExcelSheetSpec,
} from './excelWorkbook.ts';
import type { CsvClientRow, CsvSubscriptionV2Row } from './managerCsvExport.ts';
import type { ClientSubscriptionSummary } from '../../subscriptions/domain/clientSubscriptionInsights.ts';
import type { UnifiedEmailAccount } from '../../subscriptions/domain/emailRegistry.ts';
import type { PortfolioProfitabilitySummary } from '../../subscriptions/domain/accountProfitability.ts';
import {
  isMailAccountExcluded,
  mailAccountingKey,
} from '../../subscriptions/domain/excludedMailAccounting.ts';
import { resolveSubscriptionOfferName } from '../../subscriptions/domain/serviceSupplierCosts.ts';

const V2_STATUS_LABELS: Record<string, string> = {
  draft: 'Brouillon',
  planned: 'Planifié',
  pending_activation: 'Activation en attente',
  active: 'Actif',
  due_soon: 'Échéance sous 7 jours',
  expired: 'Expiré',
  suspended: 'Suspendu',
  cancelled: 'Annulé',
  archived: 'Archivé',
};

const SOURCE_LABELS: Record<string, string> = {
  manual: 'Manuel',
  store: 'Store',
  legacy_local: 'Ancien Manager',
  migration: 'Migration',
};

const ACTIVATION_LABELS: Record<string, string> = {
  activated: 'Activé',
  pending: 'En attente',
  suspended: 'Suspendu',
  cancelled: 'Annulé',
};

const ACCOUNT_STATUS_LABELS: Record<string, string> = {
  active: 'Actif',
  reserve: 'Réserve',
  replace: 'À remplacer',
  retired: 'Archivé',
};

const HEALTH_LABELS: Record<string, string> = {
  active: 'Actif',
  attention: 'À relancer',
  pending: 'À activer',
  inactive: 'Sans abo actif',
};

function sumRangeFormula(colIdx: number, startRow: number, endRow: number): string | undefined {
  if (endRow < startRow) return undefined;
  const col = columnIndexToLetters(colIdx);
  return `SUM(${col}${startRow}:${col}${endRow})`;
}

function daysBetweenIso(fromIso: string, toIso: string | null | undefined): number | null {
  if (!fromIso || !toIso || !/^\d{4}-\d{2}-\d{2}$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}$/.test(toIso)) {
    return null;
  }
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

function subStatusTone(status: string): ExcelCellTone | undefined {
  if (status === 'active') return 'ok';
  if (status === 'expired' || status === 'suspended') return 'danger';
  if (status === 'due_soon' || status === 'pending_activation') return 'warn';
  return undefined;
}

function daysTone(days: number | null): ExcelCellTone | undefined {
  if (days === null) return undefined;
  if (days <= 0) return 'danger';
  if (days <= 7) return 'warn';
  return 'ok';
}

function amountTone(val: number | null | undefined): ExcelCellTone | undefined {
  if (val === null || val === undefined || !Number.isFinite(val)) return undefined;
  if (val > 0) return 'ok';
  if (val < 0) return 'danger';
  return undefined;
}

function splitServiceAndFormula(row: CsvSubscriptionV2Row & { product_id?: string | null }): {
  service: string;
  formula: string;
} {
  const service = resolveSubscriptionOfferName(row);
  const rawFormula = (row.displayed_formula_label || row.formula_label || '').trim();
  if (rawFormula && rawFormula.toLowerCase() !== service.toLowerCase()) {
    return { service, formula: rawFormula };
  }
  const hist = (row.historical_label || '').trim();
  const dashSplit = hist.split(/\s+[—–-]\s+/);
  if (dashSplit.length >= 2) {
    return { service, formula: dashSplit.slice(1).join(' — ').trim() };
  }
  return { service, formula: rawFormula || 'Standard' };
}

export interface SubscriptionsV2ExcelOptions {
  todayIso?: string;
  filterLabel?: string;
  exportedAtIso?: string;
}

/**
 * Builds a structured 3-sheet Excel workbook for Subscriptions V2:
 * 1. Synthèse (status counts + breakdown by service with SUM formulas)
 * 2. Abonnements (Service separated from Formule, date serials, Days remaining, SUM total)
 * 3. À relancer (due_soon & expired subscriptions sorted by urgency for WhatsApp follow-ups)
 */
export function buildSubscriptionsV2ExcelSheets(
  rows: readonly (CsvSubscriptionV2Row & { product_id?: string | null })[],
  options: SubscriptionsV2ExcelOptions = {}
): ExcelSheetSpec[] {
  const todayIso = (options.todayIso ?? new Date().toISOString()).slice(0, 10);
  const exportedIso = (options.exportedAtIso ?? new Date().toISOString()).slice(0, 10);
  const scopeLabel = options.filterLabel ? options.filterLabel : 'Liste filtrée';

  const statusCounts = new Map<string, number>();
  const serviceStats = new Map<
    string,
    { total: number; active: number; dueSoon: number; expired: number; valueXof: number }
  >();

  let totalValueXof = 0;

  const enriched = rows.map((r) => {
    const { service, formula } = splitServiceAndFormula(r);
    const endIso = r.ends_on ?? r.latest_ends_on ?? null;
    const daysLeft = daysBetweenIso(todayIso, endIso);
    const price = r.latest_catalogue_price ?? r.catalogue_price ?? null;
    const numericPrice = typeof price === 'number' && Number.isFinite(price) ? Math.round(price) : null;

    statusCounts.set(r.status, (statusCounts.get(r.status) ?? 0) + 1);
    if (numericPrice !== null) totalValueXof += numericPrice;

    const svc = serviceStats.get(service) ?? {
      total: 0,
      active: 0,
      dueSoon: 0,
      expired: 0,
      valueXof: 0,
    };
    svc.total += 1;
    if (r.status === 'active') svc.active += 1;
    if (r.status === 'due_soon') svc.dueSoon += 1;
    if (r.status === 'expired') svc.expired += 1;
    if (numericPrice !== null) svc.valueXof += numericPrice;
    serviceStats.set(service, svc);

    return { row: r, service, formula, endIso, daysLeft, numericPrice };
  });

  // Sheet 1: Synthèse
  const statusOrder: Array<{ key: string; label: string; tone?: ExcelCellTone }> = [
    { key: 'active', label: 'Actifs', tone: 'ok' },
    { key: 'due_soon', label: 'Échéance sous 7 jours', tone: 'warn' },
    { key: 'expired', label: 'Expirés', tone: 'danger' },
    { key: 'pending_activation', label: 'Activation en attente', tone: 'warn' },
    { key: 'planned', label: 'Planifiés' },
    { key: 'suspended', label: 'Suspendus', tone: 'danger' },
    { key: 'archived', label: 'Archivés' },
  ];

  const summaryRows: ExcelRowSpec[] = [
    { kind: 'title', cells: [`Synthèse des abonnements · ${scopeLabel}`] },
    { kind: 'header', cells: ['Indicateur', 'Valeur', 'Remarque'] },
    { kind: 'data', cells: ['Date d’export', { value: exportedIso, format: 'date' }, `Référence échéances : ${todayIso}`] },
    { kind: 'data', cells: ['Total abonnements exportés', { value: rows.length, format: 'int' }, scopeLabel] },
    { kind: 'data', cells: ['Valeur catalogue totale', { value: totalValueXof, format: 'fcfa' }, 'Somme des tarifs catalogue enregistrés'] },
    ...statusOrder
      .filter((s) => (statusCounts.get(s.key) ?? 0) > 0)
      .map((s): ExcelRowSpec => ({
        kind: 'data',
        cells: [
          s.label,
          { value: statusCounts.get(s.key) ?? 0, format: 'int', tone: s.tone },
          rows.length > 0
            ? `${(((statusCounts.get(s.key) ?? 0) / rows.length) * 100).toFixed(1).replace('.', ',')} %`
            : '',
        ],
      })),
  ];

  const serviceList = Array.from(serviceStats.entries()).sort(
    (a, b) => b[1].total - a[1].total || b[1].valueXof - a[1].valueXof
  );

  if (serviceList.length > 0) {
    summaryRows.push(
      { kind: 'spacer', cells: [] },
      { kind: 'title', cells: ['Répartition par service'] },
      {
        kind: 'header',
        cells: ['Service', 'Total', 'Actifs', 'Sous 7 j', 'Expirés', 'Valeur catalogue (FCFA)'],
      }
    );
    const svcStartRow = summaryRows.length + 1;
    for (const [svcName, st] of serviceList) {
      summaryRows.push({
        kind: 'data',
        cells: [
          svcName,
          { value: st.total, format: 'int' },
          { value: st.active, format: 'int', tone: st.active > 0 ? 'ok' : undefined },
          { value: st.dueSoon, format: 'int', tone: st.dueSoon > 0 ? 'warn' : undefined },
          { value: st.expired, format: 'int', tone: st.expired > 0 ? 'danger' : undefined },
          { value: st.valueXof, format: 'fcfa' },
        ],
      });
    }
    const svcEndRow = summaryRows.length;
    summaryRows.push({
      kind: 'total',
      cells: [
        'Total',
        { value: rows.length, format: 'int', formula: sumRangeFormula(1, svcStartRow, svcEndRow) },
        {
          value: serviceList.reduce((s, [, x]) => s + x.active, 0),
          format: 'int',
          formula: sumRangeFormula(2, svcStartRow, svcEndRow),
        },
        {
          value: serviceList.reduce((s, [, x]) => s + x.dueSoon, 0),
          format: 'int',
          formula: sumRangeFormula(3, svcStartRow, svcEndRow),
        },
        {
          value: serviceList.reduce((s, [, x]) => s + x.expired, 0),
          format: 'int',
          formula: sumRangeFormula(4, svcStartRow, svcEndRow),
        },
        {
          value: totalValueXof,
          format: 'fcfa',
          formula: sumRangeFormula(5, svcStartRow, svcEndRow),
        },
      ],
    });
  }

  // Sheet 2: Abonnements (détaillé)
  const dStart = 2;
  const dEnd = 1 + enriched.length;
  const detailRows: ExcelRowSpec[] = [
    {
      kind: 'header',
      cells: [
        'Client',
        'Téléphone',
        'Service',
        'Formule / Durée',
        'Statut',
        'Début',
        'Fin (non incluse)',
        'Jours restants',
        'Activation',
        'Tarif catalogue (FCFA)',
        'Source',
        'Identifiant',
      ],
    },
    ...enriched.map(({ row: r, service, formula, endIso, daysLeft, numericPrice }): ExcelRowSpec => ({
      kind: 'data',
      cells: [
        r.customer_name,
        { value: r.phone ?? '', format: 'text' },
        service,
        formula,
        {
          value: V2_STATUS_LABELS[r.status] ?? r.status,
          format: 'text',
          tone: subStatusTone(r.status),
        },
        r.starts_on ? { value: r.starts_on, format: 'date' } : '',
        endIso ? { value: endIso, format: 'date' } : '',
        daysLeft !== null
          ? { value: daysLeft, format: 'int', tone: daysTone(daysLeft) }
          : '—',
        r.activation_state ? (ACTIVATION_LABELS[r.activation_state] ?? r.activation_state) : '',
        numericPrice !== null ? { value: numericPrice, format: 'fcfa' } : '',
        r.source ? (SOURCE_LABELS[r.source] ?? r.source) : '',
        { value: r.id, format: 'text' },
      ],
    })),
    {
      kind: 'total',
      cells: [
        `Total (${rows.length} abonnements)`,
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        {
          value: totalValueXof,
          format: 'fcfa',
          formula: sumRangeFormula(9, dStart, dEnd),
        },
        '',
        '',
      ],
    },
  ];

  // Sheet 3: À relancer (due_soon & expired sorted by urgency)
  const followups = enriched
    .filter((item) => item.row.status === 'due_soon' || item.row.status === 'expired')
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));

  const fStart = 2;
  const fEnd = 1 + followups.length;
  const followupValue = followups.reduce((s, x) => s + (x.numericPrice ?? 0), 0);

  const followupRows: ExcelRowSpec[] = [
    {
      kind: 'header',
      cells: [
        'Priorité',
        'Client',
        'Téléphone',
        'Service',
        'Formule / Durée',
        'Échéance',
        'Jours restants',
        'Tarif catalogue (FCFA)',
      ],
    },
    ...followups.map(({ row: r, service, formula, endIso, daysLeft, numericPrice }): ExcelRowSpec => ({
      kind: 'data',
      cells: [
        {
          value: r.status === 'expired' ? 'Urgent · Expiré' : 'Sous 7 jours',
          format: 'text',
          tone: r.status === 'expired' ? 'danger' : 'warn',
        },
        r.customer_name,
        { value: r.phone ?? '', format: 'text' },
        service,
        formula,
        endIso ? { value: endIso, format: 'date' } : '',
        daysLeft !== null ? { value: daysLeft, format: 'int', tone: daysTone(daysLeft) } : '—',
        numericPrice !== null ? { value: numericPrice, format: 'fcfa' } : '',
      ],
    })),
    ...(followups.length > 0
      ? [
          {
            kind: 'total' as const,
            cells: [
              `Total à relancer (${followups.length})`,
              '',
              '',
              '',
              '',
              '',
              '',
              {
                value: followupValue,
                format: 'fcfa' as const,
                formula: sumRangeFormula(7, fStart, fEnd),
              },
            ],
          },
        ]
      : [
          {
            kind: 'data' as const,
            cells: ['Aucune relance urgente sur cette sélection', '', '', '', '', '', '', ''],
          },
        ]),
  ];

  return [
    { name: 'Synthèse', rows: summaryRows, titleSpanCols: 6 },
    { name: 'Abonnements', rows: detailRows, freezeRow: 1, autoFilter: true },
    { name: 'À relancer', rows: followupRows, freezeRow: 1, autoFilter: true },
  ];
}

export interface ClientsExcelOptions {
  viewLabel?: string;
  exportedAtIso?: string;
  cumulativeValueByCustomerId?: ReadonlyMap<string, number>;
}

/**
 * Builds an enriched 2-sheet Excel workbook for Clients:
 * 1. Synthèse (coverage, active clients, attention needed, missing phone, total value)
 * 2. Clients (business columns: active subs, active services, next expiry date, total subs, cumulative value)
 */
export function buildClientsExcelSheets(
  clients: readonly CsvClientRow[],
  subscriptionIndex: ReadonlyMap<string, ClientSubscriptionSummary>,
  options: ClientsExcelOptions = {}
): ExcelSheetSpec[] {
  const exportedIso = (options.exportedAtIso ?? new Date().toISOString()).slice(0, 10);
  const viewLabel = options.viewLabel ?? 'Actifs';

  let withActiveCount = 0;
  let attentionCount = 0;
  let missingPhoneCount = 0;
  let totalActiveSubs = 0;
  let totalAllSubs = 0;
  let totalCumulativeValue = 0;

  const clientRows: ExcelRowSpec[] = [
    {
      kind: 'header',
      cells: [
        'Nom',
        'Téléphone',
        'Statut fiche',
        'Santé abonnement',
        'Abonnements actifs',
        'Services en cours',
        'Prochaine échéance',
        'Total abonnements',
        'Valeur cumulée (FCFA)',
        'Archivé le',
        'Identifiant',
      ],
    },
  ];

  for (const c of clients) {
    const summary = subscriptionIndex.get(c.id);
    const activeCount = summary?.activeCount ?? 0;
    const totalCount = summary?.totalCount ?? 0;
    const health = summary?.health ?? 'inactive';
    const services = summary?.services.join(', ') ?? '';
    const nextEnd = summary?.nearestEndsOn ?? null;
    const valueXof = options.cumulativeValueByCustomerId?.get(c.id) ?? null;

    if (activeCount > 0) withActiveCount += 1;
    if (health === 'attention') attentionCount += 1;
    if (!c.phone?.trim()) missingPhoneCount += 1;
    totalActiveSubs += activeCount;
    totalAllSubs += totalCount;
    if (valueXof !== null) totalCumulativeValue += Math.round(valueXof);

    const healthTone: ExcelCellTone | undefined =
      health === 'active'
        ? 'ok'
        : health === 'attention'
          ? 'danger'
          : health === 'pending'
            ? 'warn'
            : undefined;

    clientRows.push({
      kind: 'data',
      cells: [
        c.name,
        { value: c.phone ?? '', format: 'text' },
        {
          value: c.archived_at ? 'Archivé' : 'Actif',
          format: 'text',
          tone: c.archived_at ? 'warn' : 'ok',
        },
        {
          value: HEALTH_LABELS[health] ?? health,
          format: 'text',
          tone: healthTone,
        },
        { value: activeCount, format: 'int' },
        services || '—',
        nextEnd ? { value: nextEnd, format: 'date' } : '—',
        { value: totalCount, format: 'int' },
        valueXof !== null ? { value: Math.round(valueXof), format: 'fcfa' } : '—',
        c.archived_at ? { value: c.archived_at.slice(0, 10), format: 'date' } : '',
        { value: c.id, format: 'text' },
      ],
    });
  }

  const cStart = 2;
  const cEnd = 1 + clients.length;
  const hasAnyValue =
    options.cumulativeValueByCustomerId !== undefined &&
    options.cumulativeValueByCustomerId.size > 0;

  clientRows.push({
    kind: 'total',
    cells: [
      `Total (${clients.length} clients)`,
      '',
      '',
      '',
      { value: totalActiveSubs, format: 'int', formula: sumRangeFormula(4, cStart, cEnd) },
      '',
      '',
      { value: totalAllSubs, format: 'int', formula: sumRangeFormula(7, cStart, cEnd) },
      hasAnyValue
        ? { value: totalCumulativeValue, format: 'fcfa', formula: sumRangeFormula(8, cStart, cEnd) }
        : '—',
      '',
      '',
    ],
  });

  const coveragePct =
    clients.length > 0 ? Number(((withActiveCount / clients.length) * 100).toFixed(1)) : 0;

  const summaryRows: ExcelRowSpec[] = [
    { kind: 'title', cells: [`Synthèse du fichier clients · ${viewLabel}`] },
    { kind: 'header', cells: ['Indicateur', 'Valeur', 'Détail'] },
    { kind: 'data', cells: ['Date d’export', { value: exportedIso, format: 'date' }, `Vue : ${viewLabel}`] },
    { kind: 'data', cells: ['Clients exportés', { value: clients.length, format: 'int' }, ''] },
    {
      kind: 'data',
      cells: [
        'Clients avec abonnement actif',
        { value: withActiveCount, format: 'int', tone: withActiveCount > 0 ? 'ok' : undefined },
        `${coveragePct.toFixed(1).replace('.', ',')} % de couverture active`,
      ],
    },
    {
      kind: 'data',
      cells: [
        'Clients à relancer (sous 7 j / expirés)',
        { value: attentionCount, format: 'int', tone: attentionCount > 0 ? 'danger' : 'ok' },
        '',
      ],
    },
    {
      kind: 'data',
      cells: [
        'Clients sans numéro WhatsApp',
        { value: missingPhoneCount, format: 'int', tone: missingPhoneCount > 0 ? 'warn' : 'ok' },
        '',
      ],
    },
    ...(hasAnyValue
      ? [
          {
            kind: 'data' as const,
            cells: [
              'Valeur cumulée portefeuille',
              { value: totalCumulativeValue, format: 'fcfa' as const },
              'Somme des abonnements enregistrés',
            ],
          },
        ]
      : []),
  ];

  return [
    { name: 'Synthèse', rows: summaryRows, titleSpanCols: 3 },
    { name: 'Clients', rows: clientRows, freezeRow: 1, autoFilter: true },
  ];
}

export interface SharedAccountsExcelOptions {
  todayIso?: string;
  exportedAtIso?: string;
}

/**
 * Builds a comprehensive 3-sheet Excel workbook for Shared Accounts & Emails ("Comptes & mails"):
 * 1. Synthèse parc (fleet KPIs + profitability by service with SUM formulas)
 * 2. Parc e-mail (every email account with capacity, occupancy, cost, revenue, net margin, inclusion flag)
 * 3. Clients par mail (every client seat mapped to its assigned supplier email and expiry date)
 */
export function buildSharedAccountsExcelSheets(
  accounts: readonly UnifiedEmailAccount[],
  profitability: PortfolioProfitabilitySummary,
  excludedMailKeys: ReadonlySet<string>,
  options: SharedAccountsExcelOptions = {}
): ExcelSheetSpec[] {
  const exportedIso = (options.exportedAtIso ?? new Date().toISOString()).slice(0, 10);
  const todayIso = (options.todayIso ?? exportedIso).slice(0, 10);
  const profByKey = new Map(profitability.accounts.map((a) => [a.key, a]));

  const activeAccounts = accounts.filter((a) => a.status === 'active');
  const reserveAccounts = accounts.filter((a) => a.status === 'reserve');
  const excludedCount = accounts.filter(
    (a) =>
      a.status !== 'retired' &&
      isMailAccountExcluded(a.email, a.serviceFamily, excludedMailKeys)
  ).length;

  const liveAccounts = accounts.filter((a) => a.status !== 'retired');
  const totalCapacity = liveAccounts.reduce((s, a) => s + (a.capacity || 0), 0);
  const totalOccupied = liveAccounts.reduce((s, a) => s + a.committedCount, 0);
  const totalFree = Math.max(0, totalCapacity - totalOccupied);
  const fillPct = totalCapacity > 0 ? Number(((totalOccupied / totalCapacity) * 100).toFixed(1)) : 0;

  // Sheet 1: Synthèse parc
  const summaryRows: ExcelRowSpec[] = [
    { kind: 'title', cells: ['Synthèse du parc comptes & e-mails'] },
    { kind: 'header', cells: ['Indicateur', 'Valeur', 'Détail'] },
    { kind: 'data', cells: ['Date d’export', { value: exportedIso, format: 'date' }, `Référence : ${todayIso}`] },
    {
      kind: 'data',
      cells: [
        'Comptes actifs',
        { value: activeAccounts.length, format: 'int', tone: 'ok' },
        `${reserveAccounts.length} en réserve · ${excludedCount} exclu${excludedCount > 1 ? 's' : ''} des calculs`,
      ],
    },
    {
      kind: 'data',
      cells: [
        'Occupation globale',
        { value: fillPct, format: 'percent' },
        `${totalOccupied} occupées / ${totalCapacity} places (${totalFree} libres)`,
      ],
    },
    {
      kind: 'data',
      cells: [
        'Revenu mensuel récurrent',
        { value: Math.round(profitability.totalMonthlyRevenueXof), format: 'fcfa' },
        'Abonnements récurrents (< 12 mois) sur comptes inclus',
      ],
    },
    {
      kind: 'data',
      cells: [
        'Coûts fournisseurs / mois',
        { value: Math.round(profitability.totalMonthlyCostXof), format: 'fcfa' },
        `${profitability.costedAccountCount} comptes chiffrés · ${profitability.missingCostCount} sans coût`,
      ],
    },
    {
      kind: 'data',
      cells: [
        'Bénéfice net mensuel',
        profitability.totalNetMarginXof !== null
          ? {
              value: Math.round(profitability.totalNetMarginXof),
              format: 'fcfa',
              tone: amountTone(profitability.totalNetMarginXof),
            }
          : '—',
        profitability.globalMarginPercent !== null
          ? `${profitability.globalMarginPercent.toFixed(1).replace('.', ',')} % de marge`
          : '',
      ],
    },
  ];

  if (profitability.byService.length > 0) {
    summaryRows.push(
      { kind: 'spacer', cells: [] },
      { kind: 'title', cells: ['Rentabilité mensuelle par service'] },
      {
        kind: 'header',
        cells: [
          'Service',
          'Comptes',
          'Places occupées',
          'Capacité',
          'Revenu / mois (FCFA)',
          'Coût / mois (FCFA)',
          'Bénéfice / mois (FCFA)',
          'Marge (%)',
        ],
      }
    );
    const sStart = summaryRows.length + 1;
    for (const svc of profitability.byService) {
      summaryRows.push({
        kind: 'data',
        cells: [
          svc.serviceFamily,
          { value: svc.accountCount, format: 'int' },
          { value: svc.committedSeats, format: 'int' },
          { value: svc.totalCapacity, format: 'int' },
          { value: Math.round(svc.monthlyRevenueXof), format: 'fcfa' },
          svc.costedAccountCount > 0 ? { value: Math.round(svc.monthlyCostXof), format: 'fcfa' } : '—',
          svc.netMarginXof !== null
            ? {
                value: Math.round(svc.netMarginXof),
                format: 'fcfa',
                tone: amountTone(svc.netMarginXof),
              }
            : '—',
          svc.marginPercent !== null
            ? {
                value: Number(svc.marginPercent.toFixed(1)),
                format: 'percent',
                tone: amountTone(svc.marginPercent),
              }
            : '—',
        ],
      });
    }
    const sEnd = summaryRows.length;
    summaryRows.push({
      kind: 'total',
      cells: [
        'Total',
        {
          value: profitability.byService.reduce((s, x) => s + x.accountCount, 0),
          format: 'int',
          formula: sumRangeFormula(1, sStart, sEnd),
        },
        {
          value: profitability.byService.reduce((s, x) => s + x.committedSeats, 0),
          format: 'int',
          formula: sumRangeFormula(2, sStart, sEnd),
        },
        {
          value: profitability.byService.reduce((s, x) => s + x.totalCapacity, 0),
          format: 'int',
          formula: sumRangeFormula(3, sStart, sEnd),
        },
        {
          value: Math.round(profitability.totalMonthlyRevenueXof),
          format: 'fcfa',
          formula: sumRangeFormula(4, sStart, sEnd),
        },
        {
          value: Math.round(profitability.totalMonthlyCostXof),
          format: 'fcfa',
          formula: sumRangeFormula(5, sStart, sEnd),
        },
        profitability.totalNetMarginXof !== null
          ? {
              value: Math.round(profitability.totalNetMarginXof),
              format: 'fcfa',
              tone: amountTone(profitability.totalNetMarginXof),
              formula: sumRangeFormula(6, sStart, sEnd),
            }
          : '—',
        profitability.globalMarginPercent !== null
          ? {
              value: Number(profitability.globalMarginPercent.toFixed(1)),
              format: 'percent',
              tone: amountTone(profitability.globalMarginPercent),
            }
          : '—',
      ],
    });
  }

  // Sheet 2: Parc e-mail
  const aStart = 2;
  const aEnd = 1 + accounts.length;
  let sumCap = 0;
  let sumOcc = 0;
  let sumFree = 0;
  let sumCost = 0;
  let sumRev = 0;
  let sumMargin = 0;

  const accountRows: ExcelRowSpec[] = [
    {
      kind: 'header',
      cells: [
        'Adresse e-mail',
        'Service',
        'Statut',
        'Comptabilité',
        'Capacité',
        'Occupées',
        'Libres',
        'Remplissage (%)',
        'Coût fournisseur / mois (FCFA)',
        'Revenu mensuel (FCFA)',
        'Bénéfice net / mois (FCFA)',
        'Marge (%)',
        'Note',
      ],
    },
    ...accounts.map((acc): ExcelRowSpec => {
      const prof = profByKey.get(acc.key);
      const isExcluded = isMailAccountExcluded(acc.email, acc.serviceFamily, excludedMailKeys);
      const cap = acc.capacity || 0;
      const occ = acc.committedCount;
      const free = Math.max(0, cap - occ);
      const accFill = cap > 0 ? Number(((occ / cap) * 100).toFixed(1)) : null;
      const costXof =
        prof?.monthlyCostXof !== null && prof?.monthlyCostXof !== undefined
          ? Math.round(prof.monthlyCostXof)
          : acc.monthlyCostXof !== null && acc.monthlyCostXof !== undefined
            ? Math.round(acc.monthlyCostXof)
            : null;
      const revXof = prof ? Math.round(prof.monthlyRevenueXof) : 0;
      const marginXof =
        prof?.netMarginXof !== null && prof?.netMarginXof !== undefined
          ? Math.round(prof.netMarginXof)
          : null;
      const marginPct =
        prof?.marginPercent !== null && prof?.marginPercent !== undefined
          ? Number(prof.marginPercent.toFixed(1))
          : null;

      sumCap += cap;
      sumOcc += occ;
      sumFree += free;
      if (!isExcluded && acc.status !== 'retired') {
        if (costXof !== null) sumCost += costXof;
        sumRev += revXof;
        if (marginXof !== null) sumMargin += marginXof;
      }

      const accTone: ExcelCellTone | undefined =
        acc.status === 'active' ? 'ok' : acc.status === 'reserve' ? 'warn' : undefined;

      return {
        kind: 'data',
        cells: [
          { value: acc.email, format: 'text' },
          acc.serviceFamily,
          {
            value: ACCOUNT_STATUS_LABELS[acc.status] ?? acc.status,
            format: 'text',
            tone: accTone,
          },
          {
            value: isExcluded ? 'Exclu des calculs' : 'Inclus',
            format: 'text',
            tone: isExcluded ? 'warn' : 'ok',
          },
          { value: cap, format: 'int' },
          { value: occ, format: 'int' },
          { value: free, format: 'int' },
          accFill !== null ? { value: accFill, format: 'percent' } : '—',
          costXof !== null ? { value: costXof, format: 'fcfa' } : '—',
          { value: revXof, format: 'fcfa' },
          marginXof !== null
            ? { value: marginXof, format: 'fcfa', tone: amountTone(marginXof) }
            : '—',
          marginPct !== null
            ? { value: marginPct, format: 'percent', tone: amountTone(marginPct) }
            : '—',
          acc.notes || '',
        ],
      };
    }),
    {
      kind: 'total',
      cells: [
        `Total (${accounts.length} comptes)`,
        '',
        '',
        '',
        { value: sumCap, format: 'int', formula: sumRangeFormula(4, aStart, aEnd) },
        { value: sumOcc, format: 'int', formula: sumRangeFormula(5, aStart, aEnd) },
        { value: sumFree, format: 'int', formula: sumRangeFormula(6, aStart, aEnd) },
        sumCap > 0 ? { value: Number(((sumOcc / sumCap) * 100).toFixed(1)), format: 'percent' } : '—',
        { value: sumCost, format: 'fcfa' },
        { value: sumRev, format: 'fcfa' },
        { value: sumMargin, format: 'fcfa', tone: amountTone(sumMargin) },
        '',
        '',
      ],
    },
  ];

  // Sheet 3: Clients par mail
  const seatRows: ExcelRowSpec[] = [
    {
      kind: 'header',
      cells: [
        'Adresse e-mail',
        'Service',
        'Client',
        'Téléphone',
        'Formule',
        'Statut',
        'Début',
        'Fin',
        'Jours restants',
        'Comptabilité mail',
      ],
    },
  ];

  for (const acc of accounts) {
    const isExcluded = isMailAccountExcluded(acc.email, acc.serviceFamily, excludedMailKeys);
    const key = mailAccountingKey(acc.email, acc.serviceFamily);
    void key;
    for (const m of acc.members) {
      const endIso = m.ends_on ?? m.latest_ends_on ?? null;
      const daysLeft = daysBetweenIso(todayIso, endIso);
      const formula = (m.displayed_formula_label || m.formula_label || m.historical_label || '').trim();
      seatRows.push({
        kind: 'data',
        cells: [
          { value: acc.email, format: 'text' },
          acc.serviceFamily,
          m.customer_name,
          { value: m.phone ?? '', format: 'text' },
          formula,
          {
            value: V2_STATUS_LABELS[m.status] ?? m.status,
            format: 'text',
            tone: subStatusTone(m.status),
          },
          m.starts_on ? { value: m.starts_on, format: 'date' } : '',
          endIso ? { value: endIso, format: 'date' } : '',
          daysLeft !== null ? { value: daysLeft, format: 'int', tone: daysTone(daysLeft) } : '—',
          {
            value: isExcluded ? 'Exclu' : 'Inclus',
            format: 'text',
            tone: isExcluded ? 'warn' : 'ok',
          },
        ],
      });
    }
  }

  if (seatRows.length === 1) {
    seatRows.push({
      kind: 'data',
      cells: ['Aucun client assigné à une adresse e-mail pour le moment', '', '', '', '', '', '', '', '', ''],
    });
  }

  return [
    { name: 'Synthèse parc', rows: summaryRows, titleSpanCols: 8 },
    { name: 'Parc e-mail', rows: accountRows, freezeRow: 1, autoFilter: true },
    { name: 'Clients par mail', rows: seatRows, freezeRow: 1, autoFilter: true },
  ];
}
