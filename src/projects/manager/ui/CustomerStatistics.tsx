import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Minus,
  RefreshCw,
} from 'lucide-react';
import {
  buildStatisticsCsv,
  compareYears,
  computeAnnualSummary,
  computeMonthMetrics,
  parseCustomerStatisticsSnapshot,
  type CustomerStatsSnapshot,
  type MetricDelta,
} from '../domain/customerStatistics';
import {
  buildFilteredCustomerMonths,
  buildMonthlyPricingSeries,
  computeAnnualPricingSummary,
  computePortfolioValuation,
  computeSelectedMonthPricing,
  computeServicePerformanceTable,
  computeSupplierMonthlyCost,
  computeTopCustomers,
  extractAvailableServices,
  filterSubscriptionsByService,
  formatCompactFcfa,
  type CataloguePriceRef,
  type EmailAccountCostRef,
  type PricedSubscriptionRow,
} from '../domain/statisticsPricing';
import {
  MiniSparkArea,
  NetMarginColumnChart,
  RevenueColumnChart,
  VerticalColumnChart,
} from './CustomerStatisticsCharts';
import { StoreConversions } from './StoreConversions';
import './customer-statistics.css';

const formatInt = (n: number) => Math.round(n).toLocaleString('fr-FR');
const formatDecimal = (n: number, digits = 1) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: digits });
const formatFcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;
const formatSignedFcfa = (n: number) => {
  const rounded = Math.round(n);
  if (rounded > 0) return `+${rounded.toLocaleString('fr-FR')} FCFA`;
  if (rounded < 0) return `−${Math.abs(rounded).toLocaleString('fr-FR')} FCFA`;
  return '0 FCFA';
};
const marginToneClass = (v: number | null | undefined) =>
  v === null || v === undefined ? undefined : v > 0 ? 'is-ok' : v < 0 ? 'is-danger' : undefined;

const monthName = (id: string, short = false) =>
  new Intl.DateTimeFormat('fr-FR', {
    month: short ? 'short' : 'long',
    timeZone: 'UTC',
  }).format(new Date(id + '-01T00:00:00Z'));

type ChartMetricKey = 'startedValue' | 'netMargin' | 'customers';

const CHART_METRIC_LABELS: Record<ChartMetricKey, string> = {
  startedValue: 'Ventes (FCFA)',
  netMargin: 'Bénéfice net',
  customers: 'Clients',
};

const SUBSCRIPTIONS_PAGE_SIZE = 30;
const SUBSCRIPTIONS_MAX_PAGES = 20;

function DeltaInline({
  delta,
  suffix = '',
  compactFcfa = false,
}: {
  delta: MetricDelta;
  suffix?: string;
  compactFcfa?: boolean;
}) {
  if (delta.diff === null) {
    return <span className="jc-stat-delta is-neutral">—</span>;
  }
  const positive = delta.diff > 0;
  const negative = delta.diff < 0;
  const tone = positive ? 'is-up' : negative ? 'is-down' : 'is-neutral';
  const sign = positive ? '+' : '';
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;
  const formattedDiff = compactFcfa
    ? `${sign}${formatCompactFcfa(delta.diff)} F`
    : `${sign}${formatInt(delta.diff)}`;

  return (
    <span className={`jc-stat-delta ${tone}`}>
      <Icon size={13} aria-hidden="true" />
      <span>
        {formattedDiff}
        {delta.percent !== null ? ` (${sign}${formatDecimal(delta.percent)} %)` : ''}
        {suffix}
      </span>
    </span>
  );
}

export function CustomerStatistics({
  client,
  compact = false,
  initialMonth,
  onOpen,
}: {
  client: SupabaseClient;
  compact?: boolean;
  initialMonth?: string;
  onOpen?: () => void;
}) {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;

  const [year, setYear] = useState(() => initialMonth ? Number(initialMonth.slice(0, 4)) : currentYear);
  const [month, setMonth] = useState(() => initialMonth ? Number(initialMonth.slice(5, 7)) : currentMonth);
  const [metric, setMetric] = useState<ChartMetricKey>('startedValue');
  const [selectedService, setSelectedService] = useState<string>('all');

  const [snapshot, setSnapshot] = useState<CustomerStatsSnapshot | null>(null);
  const [prevYearSnapshot, setPrevYearSnapshot] = useState<CustomerStatsSnapshot | null>(null);
  const [pricedSubscriptions, setPricedSubscriptions] = useState<PricedSubscriptionRow[]>([]);
  const [cataloguePrices, setCataloguePrices] = useState<CataloguePriceRef[]>([]);
  const [emailAccounts, setEmailAccounts] = useState<EmailAccountCostRef[]>([]);
  const [pricingReady, setPricingReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    let live = true;
    setSnapshot(null);
    setPrevYearSnapshot(null);
    setPricingReady(false);
    setFailed(false);

    void (async () => {
      try {
        const primaryPromise = client.rpc('jc_customer_statistics_v2', { p_year: year });
        const prevPromise =
          !compact && year > 2000
            ? Promise.resolve(
                client.rpc('jc_customer_statistics_v2', { p_year: year - 1 })
              ).catch(() => ({ data: null, error: true }))
            : Promise.resolve({ data: null, error: null });

        const [primaryRes, prevRes] = await Promise.all([primaryPromise, prevPromise]);
        const parsed = parseCustomerStatisticsSnapshot(primaryRes.data, year);
        if (primaryRes.error || !parsed) throw Error();

        const parsedPrev =
          !prevRes.error && prevRes.data
            ? parseCustomerStatisticsSnapshot(prevRes.data, year - 1)
            : null;

        if (live) {
          setSnapshot(parsed);
          setPrevYearSnapshot(parsedPrev);
        }
      } catch {
        if (live) setFailed(true);
      }
    })();

    return () => {
      live = false;
    };
  }, [client, year, revision, compact]);

  // Hydrate FCFA subscription valuations + email account supplier costs
  useEffect(() => {
    if (!snapshot || snapshot.year !== year) return;
    let live = true;

    void (async () => {
      try {
        const cataloguePromise = (async (): Promise<CataloguePriceRef[]> => {
          try {
            const [prodRes, priceRes] = await Promise.all([
              client.from('jc_products').select('id,name'),
              client.from('jc_prices').select('product_id,duration,months,unit_price'),
            ]);
            if (prodRes.error || priceRes.error) return [];
            const nameById = new Map<string, string>(
              (prodRes.data ?? []).map((p: { id: string; name: string }) => [p.id, p.name])
            );
            return (priceRes.data ?? [])
              .map(
                (q: {
                  product_id: string;
                  duration: string;
                  months: number | null;
                  unit_price: number;
                }) => ({
                  productId: q.product_id,
                  productName: nameById.get(q.product_id) ?? '',
                  duration: q.duration,
                  months: typeof q.months === 'number' ? q.months : null,
                  unitPrice: Number(q.unit_price) || 0,
                })
              )
              .filter((item) => item.unitPrice > 0 && item.productName.length > 0);
          } catch {
            return [];
          }
        })();

        const subsPromise = (async (): Promise<PricedSubscriptionRow[]> => {
          const all: PricedSubscriptionRow[] = [];
          const maxPages = compact ? 5 : SUBSCRIPTIONS_MAX_PAGES;
          const statusParam = compact ? 'active' : 'all';

          for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
            try {
              const res = await client.rpc('jc_list_subscriptions_v2', {
                p_query: '',
                p_status: statusParam,
                p_offset: pageIndex * SUBSCRIPTIONS_PAGE_SIZE,
                p_customer: null,
              });
              if (res.error || !res.data || typeof res.data !== 'object') break;
              const payload = res.data as {
                count?: number;
                rows?: PricedSubscriptionRow[];
              };
              const chunk = Array.isArray(payload.rows) ? payload.rows : [];
              all.push(...chunk);
              const total = typeof payload.count === 'number' ? payload.count : all.length;
              if (chunk.length < SUBSCRIPTIONS_PAGE_SIZE || all.length >= total) break;
            } catch {
              break;
            }
          }
          return all;
        })();

        const emailsPromise = compact
          ? Promise.resolve([] as EmailAccountCostRef[])
          : Promise.resolve(client.rpc('jc_list_email_accounts_v2'))
              .then((res) =>
                res.error || !Array.isArray(res.data)
                  ? ([] as EmailAccountCostRef[])
                  : (res.data as EmailAccountCostRef[])
              )
              .catch(() => [] as EmailAccountCostRef[]);

        const [catPrices, subs, emails] = await Promise.all([
          cataloguePromise,
          subsPromise,
          emailsPromise,
        ]);
        if (!live) return;

        setCataloguePrices(catPrices);
        setPricedSubscriptions(subs);
        setEmailAccounts(emails);
        setPricingReady(true);
      } catch {
        if (live) setPricingReady(true);
      }
    })();

    return () => {
      live = false;
    };
  }, [client, snapshot, year, compact, revision]);

  const availableServices = useMemo(
    () => extractAvailableServices(pricedSubscriptions, emailAccounts),
    [pricedSubscriptions, emailAccounts]
  );

  const isServiceFiltered = !compact && selectedService !== 'all';

  const activeSubscriptions = useMemo(
    () =>
      isServiceFiltered
        ? filterSubscriptionsByService(pricedSubscriptions, selectedService)
        : pricedSubscriptions,
    [isServiceFiltered, pricedSubscriptions, selectedService]
  );

  const supplierCostSummary = useMemo(
    () => computeSupplierMonthlyCost(emailAccounts, isServiceFiltered ? selectedService : 'all'),
    [emailAccounts, isServiceFiltered, selectedService]
  );

  const allEffectiveSnapshotMonths = useMemo(() => {
    if (!snapshot || snapshot.year !== year) return [];
    return isServiceFiltered
      ? buildFilteredCustomerMonths(snapshot.months, activeSubscriptions)
      : snapshot.months;
  }, [snapshot, year, isServiceFiltered, activeSubscriptions]);

  const months = useMemo(
    () => allEffectiveSnapshotMonths.filter((m) => m.month.startsWith(year + '-')),
    [allEffectiveSnapshotMonths, year]
  );

  const prevYearMonths = useMemo(
    () =>
      !isServiceFiltered && prevYearSnapshot?.year === year - 1
        ? prevYearSnapshot.months.filter((m) => m.month.startsWith(year - 1 + '-'))
        : [],
    [isServiceFiltered, prevYearSnapshot, year]
  );

  const prevByMonthNum = useMemo(
    () => new Map(prevYearMonths.map((m) => [Number(m.month.slice(5, 7)), m])),
    [prevYearMonths]
  );

  const selectedId = year + '-' + String(month).padStart(2, '0');
  const analysis = useMemo(
    () =>
      snapshot?.year === year
        ? computeMonthMetrics(allEffectiveSnapshotMonths, selectedId)
        : null,
    [snapshot, year, allEffectiveSnapshotMonths, selectedId]
  );

  const annual = useMemo(() => computeAnnualSummary(months), [months]);
  const yoy = useMemo(
    () => compareYears(months, prevYearMonths, month, year - 1),
    [months, prevYearMonths, month, year]
  );

  const pricingSeries = useMemo(
    () =>
      buildMonthlyPricingSeries(
        months,
        activeSubscriptions,
        cataloguePrices,
        supplierCostSummary
      ),
    [months, activeSubscriptions, cataloguePrices, supplierCostSummary]
  );

  const pricingByMonth = useMemo(
    () => new Map(pricingSeries.map((p) => [p.month, p])),
    [pricingSeries]
  );

  const selectedPricing = useMemo(
    () => computeSelectedMonthPricing(pricingSeries, selectedId),
    [pricingSeries, selectedId]
  );

  const annualPricing = useMemo(
    () => computeAnnualPricingSummary(pricingSeries, supplierCostSummary),
    [pricingSeries, supplierCostSummary]
  );

  const portfolio = useMemo(
    () => computePortfolioValuation(activeSubscriptions, cataloguePrices, 6),
    [activeSubscriptions, cataloguePrices]
  );

  const serviceTable = useMemo(
    () => computeServicePerformanceTable(pricedSubscriptions, emailAccounts, cataloguePrices, year),
    [pricedSubscriptions, emailAccounts, cataloguePrices, year]
  );

  const topCustomers = useMemo(
    () => computeTopCustomers(activeSubscriptions, cataloguePrices, 6),
    [activeSubscriptions, cataloguePrices]
  );

  const maxMonthForYear = year === currentYear ? currentMonth : 12;

  const stepMonth = (delta: number) => {
    const nextMonth = month + delta;
    if (nextMonth < 1) {
      if (year > 2000) {
        setYear(year - 1);
        setMonth(12);
      }
      return;
    }
    if (nextMonth > maxMonthForYear) {
      if (year < currentYear) {
        setYear(year + 1);
        setMonth(1);
      }
      return;
    }
    setMonth(nextMonth);
  };

  const exportCsv = () => {
    if (!months.length) return;
    const csv = buildStatisticsCsv(year, months, pricingReady ? pricingByMonth : undefined);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const serviceSlug = isServiceFiltered
      ? '-' +
        selectedService
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      : '';
    link.download = `jc-statistiques-${year}${serviceSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (compact) {
    const recentSix = months.slice(-6);

    return (
      <section
        className="manager-panel jc-customer-stats jc-customer-stats-compact"
        aria-label="Résumé des statistiques clients"
      >
        <div className="jc-customer-stats-head">
          <div>
            <h2>Clients ce mois-ci</h2>
            {analysis ? (
              <div className="jc-compact-metric-row">
                <strong className="jc-customer-stats-count">
                  {formatInt(analysis.month.customers)}
                </strong>
                <DeltaInline delta={analysis.deltas.customers} suffix=" vs mois préc." />
              </div>
            ) : (
              <p className="jc-customer-stats-count">—</p>
            )}
          </div>
          <button type="button" onClick={onOpen}>
            <span>Voir les statistiques</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
        </div>

        {failed && (
          <p role="alert" className="jc-stats-alert">
            Statistiques indisponibles.{' '}
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              Réessayer
            </button>
          </p>
        )}
        {!snapshot && !failed && <p role="status">Chargement des statistiques…</p>}

        {analysis && (
          <div className="jc-compact-details">
            <div className="jc-compact-submetrics">
              <span>
                Nouveaux <strong>{formatInt(analysis.month.new_customers)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Renouvellements <strong>{formatInt(analysis.month.renewed)}</strong>
              </span>
              {pricingReady && portfolio.activeValue > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Actifs <strong>{formatFcfa(portfolio.activeValue)}</strong>
                  </span>
                </>
              )}
            </div>
            <MiniSparkArea months={recentSix} selectedId={selectedId} />
          </div>
        )}
      </section>
    );
  }

  const selectedMonthHasMargin = Boolean(
    pricingReady &&
      selectedPricing &&
      selectedPricing.month.hasSupplierCost &&
      selectedPricing.month.netMargin !== null
  );

  return (
    <div className="jc-stats-page">
      <section
        className="manager-panel jc-customer-stats"
        aria-label="Statistiques mensuelles des ventes, services et clients"
      >
        <header className="jc-customer-stats-head">
          <div className="jc-stats-title-block">
            <h2>Statistiques · {year}</h2>
            <p className="jc-stats-meta-line">
              <span>
                {monthName(selectedId)} {year}
              </span>
              {year === currentYear && month === currentMonth && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Mois en cours</span>
                </>
              )}
              {isServiceFiltered && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{selectedService}</span>
                </>
              )}
            </p>
          </div>
          <div className="jc-stats-head-actions">
            <button
              type="button"
              disabled={!months.length}
              onClick={exportCsv}
              title="Exporter les statistiques au format CSV"
            >
              <Download size={15} aria-hidden="true" />
              <span>Exporter CSV</span>
            </button>
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              <RefreshCw size={15} aria-hidden="true" />
              <span>Actualiser</span>
            </button>
          </div>
        </header>

        <div className="jc-stats-toolbar jc-stats-toolbar-simple">
          <div className="jc-stats-nav-group">
            <button
              type="button"
              aria-label="Mois précédent"
              disabled={year <= 2000 && month <= 1}
              onClick={() => stepMonth(-1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>

            <label>
              <span className="sr-only">Mois</span>
              <select
                aria-label="Mois"
                value={String(month).padStart(2, '0')}
                onChange={(e) => setMonth(Number(e.target.value))}
              >
                {Array.from({ length: maxMonthForYear }, (_, i) => i + 1).map((m) => {
                  const value = String(m).padStart(2, '0');
                  return (
                    <option key={m} value={value}>
                      {monthName(year + '-' + value)}
                    </option>
                  );
                })}
              </select>
            </label>

            <label>
              <span className="sr-only">Année</span>
              <select
                aria-label="Année"
                value={year}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setSnapshot(null);
                  setYear(next);
                  setMonth((m) => (next === currentYear ? Math.min(m, currentMonth) : m));
                }}
              >
                {Array.from(
                  { length: Math.max(1, currentYear - 1999) },
                  (_, i) => currentYear - i
                ).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              aria-label="Mois suivant"
              disabled={year >= currentYear && month >= currentMonth}
              onClick={() => stepMonth(1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>

          {availableServices.length > 0 && (
            <div className="jc-stats-service-filter">
              <label>
                <span className="sr-only">Filtrer par service</span>
                <select
                  aria-label="Filtrer par service"
                  value={selectedService}
                  onChange={(e) => setSelectedService(e.target.value)}
                >
                  <option value="all">Tous les services</option>
                  {availableServices.map((svc) => (
                    <option key={svc} value={svc}>
                      {svc}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {isServiceFiltered && (
          <div className="jc-stats-filter-banner" role="status">
            <span>
              Service affiché : <strong>{selectedService}</strong> · {activeSubscriptions.length}{' '}
              abonnement{activeSubscriptions.length > 1 ? 's' : ''}
            </span>
            <button
              type="button"
              className="jc-stats-service-reset"
              onClick={() => setSelectedService('all')}
            >
              Tous les services
            </button>
          </div>
        )}

        {failed && (
          <div role="alert" className="jc-stats-alert">
            <span>Statistiques indisponibles. Actualisez pour réessayer.</span>
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              Réessayer
            </button>
          </div>
        )}

        {!snapshot && !failed && (
          <div className="jc-stats-skeleton" role="status" aria-label="Chargement des statistiques">
            <div className="jc-skel-hero" />
            <div className="jc-skel-chart" />
          </div>
        )}

        {analysis && (
          <div className="jc-stats-unified">
            {/* 1. Ventes, coûts, bénéfice net & clients du mois */}
            <div
              className="jc-finance-strip"
              role="group"
              aria-label={`Indicateurs clés · ${monthName(selectedId)} ${year}`}
            >
              <div>
                <span>Ventes · {monthName(selectedId, true)}</span>
                <strong>
                  {pricingReady && selectedPricing
                    ? formatFcfa(selectedPricing.month.startedValue)
                    : '—'}
                </strong>
                {pricingReady && selectedPricing ? (
                  <>
                    <DeltaInline delta={selectedPricing.startedDelta} compactFcfa />
                    <small>
                      {formatInt(selectedPricing.month.startedCount)} abonnement
                      {selectedPricing.month.startedCount > 1 ? 's' : ''} démarré
                      {selectedPricing.month.startedCount > 1 ? 's' : ''}
                      {selectedPricing.month.annualSales > 0 &&
                        ` · dont ${formatFcfa(selectedPricing.month.annualSales)} en offres annuelles`}
                    </small>
                  </>
                ) : (
                  <small>Chargement…</small>
                )}
              </div>

              <div>
                <span>Coût fournisseurs / mois</span>
                <strong>
                  {pricingReady
                    ? supplierCostSummary.costedAccountCount > 0
                      ? formatFcfa(supplierCostSummary.totalMonthlyCostXof)
                      : 'Non saisi'
                    : '—'}
                </strong>
                <small>
                  {pricingReady
                    ? supplierCostSummary.costedAccountCount > 0
                      ? `${supplierCostSummary.costedAccountCount} compte${
                          supplierCostSummary.costedAccountCount > 1 ? 's' : ''
                        } renseigné${supplierCostSummary.costedAccountCount > 1 ? 's' : ''}${
                          supplierCostSummary.missingCostAccountCount > 0
                            ? ` · ${supplierCostSummary.missingCostAccountCount} sans coût`
                            : ''
                        }`
                      : 'À renseigner dans Comptes & mails'
                    : 'Calcul en cours…'}
                </small>
              </div>

              <div>
                <span>Bénéfice net · {monthName(selectedId, true)}</span>
                <strong
                  className={
                    selectedMonthHasMargin
                      ? marginToneClass(selectedPricing?.month.netMargin)
                      : undefined
                  }
                >
                  {selectedMonthHasMargin && selectedPricing?.month.netMargin !== null
                    ? formatSignedFcfa(selectedPricing!.month.netMargin!)
                    : '—'}
                </strong>
                <small>
                  {selectedMonthHasMargin && selectedPricing
                    ? `${
                        selectedPricing.month.marginPercent !== null
                          ? `${formatDecimal(selectedPricing.month.marginPercent)} % de marge · `
                          : ''
                      }Revenu récurrent ${formatCompactFcfa(selectedPricing.month.normalizedCoveredValue)} F/mois`
                    : pricingReady
                      ? supplierCostSummary.costedAccountCount === 0
                        ? 'Ajoutez vos coûts dans Comptes & mails'
                        : 'Aucune activité sur ce mois'
                      : 'Calcul en cours…'}
                </small>
              </div>

              <div>
                <span>Clients · {monthName(selectedId, true)}</span>
                <strong>{formatInt(analysis.month.customers)}</strong>
                <DeltaInline delta={analysis.deltas.customers} suffix=" vs mois préc." />
                <small>
                  {formatInt(analysis.month.new_customers)} nouv. ·{' '}
                  {formatInt(analysis.month.renewed)} renouv.
                  {analysis.renewalRate !== null
                    ? ` (${formatDecimal(analysis.renewalRate, 0)} %)`
                    : ''}
                </small>
              </div>
            </div>

            {/* 2. Un seul graphique mensuel épuré (3 choix simples) */}
            <div className="jc-section-block">
              <div className="jc-section-head">
                <div>
                  <h3>
                    Évolution mensuelle · {CHART_METRIC_LABELS[metric]} ({year})
                  </h3>
                  <div className="jc-legend-items">
                    {metric === 'customers' ? (
                      <>
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-forest" aria-hidden="true" />
                          Renouvellements
                        </span>
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-amber" aria-hidden="true" />
                          Nouveaux clients
                        </span>
                      </>
                    ) : metric === 'netMargin' ? (
                      <>
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-forest" aria-hidden="true" />
                          {annualPricing.hasSupplierCost ? 'Bénéfice mensuel' : 'Revenu mensuel récurrent'}
                        </span>
                        {annualPricing.hasSupplierCost && (
                          <span className="jc-legend-item">
                            <i className="jc-swatch is-danger" aria-hidden="true" />
                            Déficit mensuel
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="jc-legend-item">
                        <i className="jc-swatch is-amber" aria-hidden="true" />
                        Ventes démarrées chaque mois · cliquez sur un mois pour le sélectionner
                      </span>
                    )}
                  </div>
                </div>

                <div className="jc-stats-metric-controls">
                  <div
                    className="jc-stats-metric-seg"
                    role="group"
                    aria-label="Indicateur du graphique"
                  >
                    {(Object.keys(CHART_METRIC_LABELS) as ChartMetricKey[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={metric === key}
                        onClick={() => setMetric(key)}
                      >
                        {CHART_METRIC_LABELS[key]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {metric === 'netMargin' ? (
                <NetMarginColumnChart
                  series={pricingSeries}
                  selectedId={selectedId}
                  year={year}
                  onSelectMonth={setMonth}
                  showMonthStrip={false}
                />
              ) : metric === 'startedValue' ? (
                <RevenueColumnChart
                  series={pricingSeries}
                  field="startedValue"
                  selectedId={selectedId}
                  year={year}
                  onSelectMonth={setMonth}
                  showMonthStrip={false}
                />
              ) : (
                <VerticalColumnChart
                  months={months}
                  prevByMonthNum={prevByMonthNum}
                  metric="customers"
                  selectedId={selectedId}
                  comparePrevYear={false}
                  year={year}
                  onSelectMonth={setMonth}
                  showMonthStrip={false}
                />
              )}
            </div>

            {/* 3. Tableau par service */}
            <div className="jc-section-block jc-section-divided">
              <div className="jc-section-head">
                <div>
                  <h3>Performance par service</h3>
                  <p className="jc-section-sub">
                    Les offres annuelles comptent une seule fois dans les ventes du mois de début.
                    Elles ne génèrent aucun revenu mensuel récurrent.
                  </p>
                </div>
              </div>

              {serviceTable.rows.length === 0 ? (
                <p className="jc-stats-muted-note">
                  Aucun service enregistré pour le moment.
                </p>
              ) : (
                <div className="jc-stats-table-wrap">
                  <table className="jc-stats-table">
                    <thead>
                      <tr>
                        <th>Service</th>
                        <th className="is-num">Actifs</th>
                        <th className="is-num">Ventes ({year})</th>
                        <th className="is-num">Revenu / mois</th>
                        <th className="is-num">Coût / mois</th>
                        <th className="is-num">Bénéfice / mois</th>
                        <th className="is-num">Marge</th>
                      </tr>
                    </thead>
                    <tbody>
                      {serviceTable.rows.map((row) => {
                        const isSelected =
                          isServiceFiltered &&
                          selectedService.toLowerCase() === row.service.toLowerCase();
                        return (
                          <tr
                            key={row.service}
                            className={isSelected ? 'is-selected' : undefined}
                            onClick={() =>
                              setSelectedService(isSelected ? 'all' : row.service)
                            }
                          >
                            <td>
                              <button
                                type="button"
                                className="jc-table-month-btn jc-service-row-btn"
                                aria-pressed={isSelected}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedService(isSelected ? 'all' : row.service);
                                }}
                              >
                                {row.service}
                              </button>
                            </td>
                            <td className="is-num">
                              <strong>{formatInt(row.activeCount)}</strong>
                            </td>
                            <td className="is-num">
                              {row.yearSalesXof > 0 ? formatFcfa(row.yearSalesXof) : '—'}
                            </td>
                            <td className="is-num">
                              {row.monthlyRevenueXof > 0 || row.annualActiveCount > 0
                                ? formatFcfa(row.monthlyRevenueXof)
                                : '—'}
                            </td>
                            <td className="is-num">
                              {row.costedAccounts > 0 ? formatFcfa(row.monthlyCostXof) : '—'}
                            </td>
                            <td className="is-num">
                              <strong className={marginToneClass(row.monthlyProfitXof)}>
                                {row.monthlyProfitXof !== null
                                  ? formatSignedFcfa(row.monthlyProfitXof)
                                  : '—'}
                              </strong>
                            </td>
                            <td className="is-num">
                              <span className={marginToneClass(row.monthlyProfitXof)}>
                                {row.marginPercent !== null ? `${formatInt(row.marginPercent)} %` : '—'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th>Total</th>
                        <th className="is-num">{formatInt(serviceTable.totals.activeCount)}</th>
                        <th className="is-num">
                          {formatFcfa(serviceTable.totals.yearSalesXof)}
                        </th>
                        <th className="is-num">
                          {formatFcfa(serviceTable.totals.monthlyRevenueXof)}
                        </th>
                        <th className="is-num">
                          {serviceTable.totals.costedAccounts > 0
                            ? formatFcfa(serviceTable.totals.monthlyCostXof)
                            : '—'}
                        </th>
                        <th className="is-num">
                          <span className={marginToneClass(serviceTable.totals.monthlyProfitXof)}>
                            {serviceTable.totals.monthlyProfitXof !== null
                              ? formatSignedFcfa(serviceTable.totals.monthlyProfitXof)
                              : '—'}
                          </span>
                        </th>
                        <th className="is-num">
                          <span className={marginToneClass(serviceTable.totals.monthlyProfitXof)}>
                            {serviceTable.totals.marginPercent !== null
                              ? `${formatInt(serviceTable.totals.marginPercent)} %`
                              : '—'}
                          </span>
                        </th>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* 4. Clients & fidélité */}
            <div className="jc-clients-loyalty-split">
              <div className="jc-top-clients-panel">
                <h3>
                  Meilleurs clients{isServiceFiltered ? ` · ${selectedService}` : ''}
                </h3>
                {topCustomers.length === 0 ? (
                  <p className="jc-stats-muted-note">
                    Aucun client enregistré sur ce périmètre.
                  </p>
                ) : (
                  <div className="jc-stats-table-wrap">
                    <table className="jc-stats-table">
                      <thead>
                        <tr>
                          <th>Client</th>
                          <th>Services</th>
                          <th className="is-num">Actifs</th>
                          <th className="is-num">Valeur</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topCustomers.map((cust) => (
                          <tr key={cust.customerKey} className="jc-row-static">
                            <td>
                              <div className="jc-top-client-name">
                                <strong>{cust.name}</strong>
                                {cust.phone && (
                                  <span className="jc-top-client-sub">{cust.phone}</span>
                                )}
                              </div>
                            </td>
                            <td>
                              <span className="jc-top-client-services">
                                {cust.services.slice(0, 2).join(', ')}
                                {cust.services.length > 2
                                  ? ` +${cust.services.length - 2}`
                                  : ''}
                              </span>
                            </td>
                            <td className="is-num">
                              {formatInt(cust.activeCount)} / {formatInt(cust.totalCount)}
                            </td>
                            <td className="is-num">
                              <strong>
                                {cust.totalValueXof > 0 ? formatFcfa(cust.totalValueXof) : '—'}
                              </strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="jc-loyalty-panel">
                <h3>Fidélité &amp; bilan · {year}</h3>
                <dl className="jc-key-figures">
                  <div>
                    <dt>Ventes cumulées ({year})</dt>
                    <dd>{pricingReady ? formatFcfa(annualPricing.totalStartedValue) : '—'}</dd>
                  </div>
                  <div>
                    <dt>Valeur catalogue des abonnements actifs aujourd’hui</dt>
                    <dd>{pricingReady ? formatFcfa(portfolio.activeValue) : '—'}</dd>
                  </div>
                  <div>
                    <dt>Clients cumulés ({year})</dt>
                    <dd>{formatInt(annual.totalCustomerMonths)}</dd>
                  </div>
                  <div>
                    <dt>Nouveaux clients</dt>
                    <dd>
                      {formatInt(annual.totalNewCustomers)}
                      {annual.totalCustomerMonths > 0
                        ? ` (${formatDecimal(
                            (annual.totalNewCustomers / annual.totalCustomerMonths) * 100,
                            0
                          )} %)`
                        : ''}
                    </dd>
                  </div>
                  <div>
                    <dt>Taux de renouvellement moyen</dt>
                    <dd>
                      {annual.avgRenewalRate !== null
                        ? `${formatDecimal(annual.avgRenewalRate)} %`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Meilleur mois</dt>
                    <dd>
                      {annual.bestMonth
                        ? `${monthName(annual.bestMonth.month)} · ${formatInt(
                            annual.bestMonth.customers
                          )} clients`
                        : '—'}
                    </dd>
                  </div>
                  {yoy && yoy.ytdPreviousCustomers > 0 && yoy.ytdPercent !== null && (
                    <div>
                      <dt>Évolution vs {yoy.previousYear}</dt>
                      <dd className={marginToneClass(yoy.ytdPercent)}>
                        {yoy.ytdPercent > 0 ? '+' : ''}
                        {formatDecimal(yoy.ytdPercent)} %
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            </div>
          </div>
        )}
      </section>

      <StoreConversions client={client} revision={revision} />
    </div>
  );
}
