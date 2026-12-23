import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  LayoutDashboard,
  Minus,
  RefreshCw,
  Table2,
  TrendingUp,
} from 'lucide-react';
import {
  buildStatisticsCsv,
  compareYears,
  computeAnnualSummary,
  computeMonthMetrics,
  computeQuarterlyBreakdown,
  parseCustomerStatisticsSnapshot,
  type CustomerMetricKey,
  type CustomerStatsSnapshot,
  type MetricDelta,
} from '../domain/customerStatistics';
import {
  buildMonthlyPricingSeries,
  computeAnnualPricingSummary,
  computePortfolioValuation,
  computeSelectedMonthPricing,
  formatCompactFcfa,
  type CataloguePriceRef,
  type PricedSubscriptionRow,
} from '../domain/statisticsPricing';
import {
  MiniSparkArea,
  RetentionDonut,
  RetentionRateChart,
  RevenueColumnChart,
  RevenueTrendChart,
  TopServicesValuation,
  TrendAreaChart,
  VerticalColumnChart,
} from './CustomerStatisticsCharts';
import { StoreConversions } from './StoreConversions';
import './customer-statistics.css';

const formatInt = (n: number) => Math.round(n).toLocaleString('fr-FR');
const formatDecimal = (n: number, digits = 1) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: digits });
const formatFcfa = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} FCFA`;

const monthName = (id: string, short = false) =>
  new Intl.DateTimeFormat('fr-FR', {
    month: short ? 'short' : 'long',
    timeZone: 'UTC',
  }).format(new Date(id + '-01T00:00:00Z'));

type ChartMetricKey = CustomerMetricKey | 'startedValue' | 'coveredValue';

const CHART_METRIC_LABELS: Record<ChartMetricKey, string> = {
  customers: 'Clients du mois',
  new_customers: 'Nouveaux',
  renewed: 'Renouvellements',
  covered: 'Couverts',
  startedValue: 'Ventes du mois (FCFA)',
  coveredValue: 'Parc actif du mois (FCFA)',
};

type StatisticsModel = 'executive' | 'trends' | 'ledger';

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
  onOpen,
}: {
  client: SupabaseClient;
  compact?: boolean;
  onOpen?: () => void;
}) {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;

  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(currentMonth);
  const [model, setModel] = useState<StatisticsModel>('executive');
  const [metric, setMetric] = useState<ChartMetricKey>('customers');
  const [comparePrevYear, setComparePrevYear] = useState(false);
  const [showCoveredLine, setShowCoveredLine] = useState(true);

  const [snapshot, setSnapshot] = useState<CustomerStatsSnapshot | null>(null);
  const [prevYearSnapshot, setPrevYearSnapshot] = useState<CustomerStatsSnapshot | null>(null);
  const [pricedSubscriptions, setPricedSubscriptions] = useState<PricedSubscriptionRow[]>([]);
  const [cataloguePrices, setCataloguePrices] = useState<CataloguePriceRef[]>([]);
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

  // Hydrate FCFA subscription valuations from V2 subscriptions + official catalogue prices (zero direct payment dependency)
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

        const [catPrices, subs] = await Promise.all([cataloguePromise, subsPromise]);
        if (!live) return;

        setCataloguePrices(catPrices);
        setPricedSubscriptions(subs);
        setPricingReady(true);
      } catch {
        if (live) setPricingReady(true);
      }
    })();

    return () => {
      live = false;
    };
  }, [client, snapshot, year, compact, revision]);

  const months = useMemo(
    () =>
      snapshot?.year === year
        ? snapshot.months.filter((m) => m.month.startsWith(year + '-'))
        : [],
    [snapshot, year]
  );

  const prevYearMonths = useMemo(
    () =>
      prevYearSnapshot?.year === year - 1
        ? prevYearSnapshot.months.filter((m) => m.month.startsWith(year - 1 + '-'))
        : [],
    [prevYearSnapshot, year]
  );

  const prevByMonthNum = useMemo(
    () => new Map(prevYearMonths.map((m) => [Number(m.month.slice(5, 7)), m])),
    [prevYearMonths]
  );

  const selectedId = year + '-' + String(month).padStart(2, '0');
  const analysis = useMemo(
    () => (snapshot?.year === year ? computeMonthMetrics(snapshot.months, selectedId) : null),
    [snapshot, year, selectedId]
  );

  const annual = useMemo(() => computeAnnualSummary(months), [months]);
  const quarters = useMemo(() => computeQuarterlyBreakdown(months), [months]);
  const yoy = useMemo(
    () => compareYears(months, prevYearMonths, month, year - 1),
    [months, prevYearMonths, month, year]
  );

  const pricingSeries = useMemo(
    () => buildMonthlyPricingSeries(months, pricedSubscriptions, cataloguePrices),
    [months, pricedSubscriptions, cataloguePrices]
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
    () => computeAnnualPricingSummary(pricingSeries),
    [pricingSeries]
  );

  const portfolio = useMemo(
    () => computePortfolioValuation(pricedSubscriptions, cataloguePrices, 6),
    [pricedSubscriptions, cataloguePrices]
  );

  const maxQuarterTotal = useMemo(
    () => Math.max(1, ...quarters.map((q) => q.totalCustomerMonths)),
    [quarters]
  );

  const maxMonthForYear = year === currentYear ? currentMonth : 12;
  const isPriceMetric = metric === 'startedValue' || metric === 'coveredValue';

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
    link.download = `jc-statistiques-${year}.csv`;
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
              <span aria-hidden="true">·</span>
              <span>
                Couverts <strong>{formatInt(analysis.month.covered)}</strong>
              </span>
              {pricingReady && portfolio.activeValue > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Portefeuille actif <strong>{formatFcfa(portfolio.activeValue)}</strong>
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

  return (
    <div className="jc-stats-page">
      <section
        className="manager-panel jc-customer-stats"
        aria-label="Statistiques mensuelles des clients et valorisation tarifaire"
      >
        <header className="jc-customer-stats-head">
          <div className="jc-stats-title-block">
            <h2>Statistiques clients &amp; tarifs · {year}</h2>
            <p className="jc-stats-meta-line">
              <span>
                {monthName(selectedId)} {year}
              </span>
              {year === currentYear && month === currentMonth && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Mois en cours (provisoire)</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>Registre abonnements V2 &amp; tarifs catalogue FCFA</span>
            </p>
          </div>
          <div className="jc-stats-head-actions">
            <button
              type="button"
              disabled={!months.length}
              onClick={exportCsv}
              title="Exporter les statistiques clients et valorisations FCFA au format CSV"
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

        <div className="jc-stats-toolbar">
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

          <div
            className="jc-model-switcher"
            role="group"
            aria-label="Modèle de présentation des statistiques"
          >
            <button
              type="button"
              aria-pressed={model === 'executive'}
              onClick={() => setModel('executive')}
            >
              <LayoutDashboard size={14} aria-hidden="true" />
              <span>Exécutif</span>
            </button>
            <button
              type="button"
              aria-pressed={model === 'trends'}
              onClick={() => setModel('trends')}
            >
              <Activity size={14} aria-hidden="true" />
              <span>Courbes</span>
            </button>
            <button
              type="button"
              aria-pressed={model === 'ledger'}
              onClick={() => setModel('ledger')}
            >
              <Table2 size={14} aria-hidden="true" />
              <span>Registre</span>
            </button>
          </div>
        </div>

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
          <>
            {model === 'executive' && (
              <div className="jc-model-executive">
                <div className="jc-exec-hero">
                  <div className="jc-exec-spotlight">
                    <div className="jc-exec-primary">
                      <span className="jc-exec-kicker">
                        Clients actifs démarrés · {monthName(selectedId)} {year}
                      </span>
                      <div className="jc-exec-big-row">
                        <strong className="jc-exec-big-num">
                          {formatInt(analysis.month.customers)}
                        </strong>
                        <DeltaInline delta={analysis.deltas.customers} suffix=" vs mois préc." />
                      </div>
                      {yoy?.sameMonthPrevious && (
                        <p className="jc-exec-yoy-note">
                          Même mois en {year - 1} :{' '}
                          <strong>{formatInt(yoy.sameMonthPrevious.customers)}</strong>
                          {yoy.sameMonthPercent !== null && (
                            <>
                              {' · '}
                              {yoy.sameMonthPercent > 0 ? '+' : ''}
                              {formatDecimal(yoy.sameMonthPercent)} % sur un an
                            </>
                          )}
                        </p>
                      )}
                    </div>

                    <div className="jc-exec-subgrid">
                      <div className="jc-exec-subitem">
                        <span>Nouveaux clients</span>
                        <strong>{formatInt(analysis.month.new_customers)}</strong>
                        <DeltaInline delta={analysis.deltas.new_customers} />
                      </div>
                      <div className="jc-exec-subitem">
                        <span>Renouvellements</span>
                        <strong>{formatInt(analysis.month.renewed)}</strong>
                        <DeltaInline delta={analysis.deltas.renewed} />
                      </div>
                      <div className="jc-exec-subitem">
                        <span>Clients couverts (estim.)</span>
                        <strong>{formatInt(analysis.month.covered)}</strong>
                        <DeltaInline delta={analysis.deltas.covered} />
                      </div>
                    </div>
                  </div>

                  <div className="jc-exec-donut-col">
                    <RetentionDonut
                      month={analysis.month}
                      annualAvgRenewal={annual.avgRenewalRate}
                    />
                  </div>
                </div>

                <div
                  className="jc-finance-strip"
                  role="group"
                  aria-label={`Valorisation tarifaire en FCFA · ${monthName(selectedId)} ${year}`}
                >
                  <div>
                    <span>Ventes du mois · {monthName(selectedId, true)}</span>
                    <strong>
                      {pricingReady && selectedPricing
                        ? formatFcfa(selectedPricing.month.startedValue)
                        : '—'}
                    </strong>
                    {pricingReady && selectedPricing ? (
                      <>
                        <DeltaInline delta={selectedPricing.startedDelta} compactFcfa />
                        <small>Abonnements démarrés ce mois</small>
                      </>
                    ) : (
                      <small>Abonnements démarrés ce mois</small>
                    )}
                  </div>
                  <div>
                    <span>Parc actif du mois</span>
                    <strong>
                      {pricingReady && selectedPricing
                        ? formatFcfa(selectedPricing.month.coveredValue)
                        : '—'}
                    </strong>
                    {pricingReady && selectedPricing ? (
                      <>
                        <DeltaInline delta={selectedPricing.coveredDelta} compactFcfa />
                        <small>Tous les abonnements en cours ce mois</small>
                      </>
                    ) : (
                      <small>Tous les abonnements en cours ce mois</small>
                    )}
                  </div>
                  <div>
                    <span>Portefeuille actif aujourd’hui</span>
                    <strong>{pricingReady ? formatFcfa(portfolio.activeValue) : '—'}</strong>
                    <small>
                      {pricingReady
                        ? `${portfolio.activeCount} actif${portfolio.activeCount > 1 ? 's' : ''} en ce moment${
                            portfolio.dueSoonValue > 0
                              ? ` · ${formatCompactFcfa(portfolio.dueSoonValue)} F sous 7 j`
                              : ''
                          }`
                        : 'Calcul en cours…'}
                    </small>
                  </div>
                  <div>
                    <span>Panier moyen · {monthName(selectedId, true)}</span>
                    <strong>
                      {pricingReady && selectedPricing?.month.avgTicket
                        ? formatFcfa(selectedPricing.month.avgTicket)
                        : pricingReady && portfolio.avgActivePrice
                          ? formatFcfa(portfolio.avgActivePrice)
                          : '—'}
                    </strong>
                    <small>
                      {pricingReady
                        ? portfolio.expiredValue > 0
                          ? `Prix moyen / ab. · Expirés : ${formatCompactFcfa(portfolio.expiredValue)} F`
                          : 'Prix moyen par abonnement (tarifs catalogue)'
                        : 'Tarifs catalogue'}
                    </small>
                  </div>
                </div>
                <p className="jc-stats-glossary">
                  <strong>Ventes du mois</strong> = abonnements commencés pendant ce mois.{' '}
                  <strong>Parc actif du mois</strong> = tous les abonnements en cours ce mois-ci (y compris ceux de 3 à 12 mois démarrés avant). Estimations basées sur vos tarifs catalogue.
                </p>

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
                              Renouvellements &amp; fidèles
                            </span>
                            <span className="jc-legend-item">
                              <i className="jc-swatch is-amber" aria-hidden="true" />
                              Nouveaux clients
                            </span>
                          </>
                        ) : metric === 'startedValue' ? (
                          <span className="jc-legend-item">
                            <i className="jc-swatch is-amber" aria-hidden="true" />
                            Ventes du mois {year} (FCFA)
                          </span>
                        ) : (
                          <span className="jc-legend-item">
                            <i className="jc-swatch is-forest" aria-hidden="true" />
                            {CHART_METRIC_LABELS[metric]} {year}
                          </span>
                        )}
                        {!isPriceMetric && comparePrevYear && prevYearMonths.length > 0 && (
                          <span className="jc-legend-item">
                            <i className="jc-swatch is-line-prev" aria-hidden="true" />
                            Courbe {year - 1}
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

                      {!isPriceMetric && prevYearMonths.length > 0 && (
                        <button
                          type="button"
                          className="jc-stats-toggle-btn"
                          aria-pressed={comparePrevYear}
                          onClick={() => setComparePrevYear((v) => !v)}
                        >
                          <TrendingUp size={14} aria-hidden="true" />
                          <span>Comparer {year - 1}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isPriceMetric ? (
                    <RevenueColumnChart
                      series={pricingSeries}
                      field={metric}
                      selectedId={selectedId}
                      year={year}
                      onSelectMonth={setMonth}
                    />
                  ) : (
                    <VerticalColumnChart
                      months={months}
                      prevByMonthNum={prevByMonthNum}
                      metric={metric}
                      selectedId={selectedId}
                      comparePrevYear={comparePrevYear}
                      year={year}
                      onSelectMonth={setMonth}
                    />
                  )}
                </div>

                <div className="jc-exec-bottom-split">
                  <div className="jc-exec-summary-list">
                    <h3>Repères annuels · {year}</h3>
                    <dl className="jc-key-figures">
                      <div>
                        <dt>Moyenne mensuelle</dt>
                        <dd>{formatDecimal(annual.avgCustomersPerMonth)} clients / mois</dd>
                      </div>
                      <div>
                        <dt>Ventes cumulées ({year})</dt>
                        <dd>{pricingReady ? formatFcfa(annualPricing.totalStartedValue) : '—'}</dd>
                      </div>
                      <div>
                        <dt>Parc actif moyen / mois</dt>
                        <dd>
                          {pricingReady ? formatFcfa(annualPricing.avgMonthlyCoveredValue) : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt>Panier moyen ({year})</dt>
                        <dd>
                          {pricingReady && annualPricing.avgTicket
                            ? formatFcfa(annualPricing.avgTicket)
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt>Meilleur mois (clients)</dt>
                        <dd>
                          {annual.bestMonth
                            ? `${monthName(annual.bestMonth.month)} · ${formatInt(annual.bestMonth.customers)}`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt>Meilleur mois (valeur FCFA)</dt>
                        <dd>
                          {pricingReady && annualPricing.bestValueMonth
                            ? `${monthName(annualPricing.bestValueMonth.month)} · ${formatFcfa(
                                annualPricing.bestValueMonth.startedValue > 0
                                  ? annualPricing.bestValueMonth.startedValue
                                  : annualPricing.bestValueMonth.coveredValue
                              )}`
                            : '—'}
                        </dd>
                      </div>
                      {yoy && yoy.ytdPreviousCustomers > 0 && (
                        <div>
                          <dt>Cumul clients vs {yoy.previousYear}</dt>
                          <dd>
                            {yoy.ytdPercent !== null
                              ? `${yoy.ytdPercent > 0 ? '+' : ''}${formatDecimal(yoy.ytdPercent)} %`
                              : '—'}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>

                  <div className="jc-exec-quarters-panel">
                    <h3>Rythme trimestriel · {year}</h3>
                    <ul className="jc-quarter-bars">
                      {quarters.map((q) => {
                        const totalW = Math.round((q.totalCustomerMonths / maxQuarterTotal) * 100);
                        const newW =
                          q.totalCustomerMonths > 0
                            ? Math.round((q.totalNewCustomers / maxQuarterTotal) * 100)
                            : 0;
                        const baseW = Math.max(0, totalW - newW);
                        return (
                          <li key={q.quarter} className="jc-quarter-bar-item">
                            <div className="jc-quarter-bar-top">
                              <strong>
                                {q.label} <span>· {q.rangeLabel}</span>
                              </strong>
                              <span className="jc-quarter-bar-meta">
                                {formatInt(q.totalCustomerMonths)} clients
                                {q.renewalRate !== null
                                  ? ` · ${formatDecimal(q.renewalRate, 0)} % renouv.`
                                  : ''}
                              </span>
                            </div>
                            <svg
                              className="jc-quarter-svg"
                              viewBox="0 0 100 8"
                              preserveAspectRatio="none"
                              aria-hidden="true"
                            >
                              <rect x="0" y="0" width="100" height="8" rx="2" className="jc-bar-bg" />
                              {baseW > 0 && (
                                <rect
                                  x="0"
                                  y="0"
                                  width={baseW}
                                  height="8"
                                  rx="2"
                                  className="jc-bar-fill-main"
                                />
                              )}
                              {newW > 0 && (
                                <rect
                                  x={baseW}
                                  y="0"
                                  width={newW}
                                  height="8"
                                  rx="2"
                                  className="jc-bar-fill-amber"
                                />
                              )}
                            </svg>
                            <div className="jc-quarter-bar-sub">
                              <span>Nouveaux : {formatInt(q.totalNewCustomers)}</span>
                              <span>Renouvellements : {formatInt(q.totalRenewed)}</span>
                              <span>Moy. {formatDecimal(q.avgCustomers)} / mois</span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>

                <div className="jc-exec-valuation-block">
                  <div className="jc-exec-valuation-main">
                    <h3>Top services actifs par valeur tarifaire (FCFA)</h3>
                    <TopServicesValuation services={portfolio.topServices} />
                  </div>
                  <div className="jc-exec-valuation-side">
                    <h3>État du portefeuille tarifaire</h3>
                    <dl className="jc-key-figures">
                      <div>
                        <dt>Abonnements actifs</dt>
                        <dd>
                          {formatFcfa(portfolio.activeValue)} ({portfolio.activeCount})
                        </dd>
                      </div>
                      <div>
                        <dt>Échéances sous 7 jours</dt>
                        <dd>
                          {formatFcfa(portfolio.dueSoonValue)} ({portfolio.dueSoonCount})
                        </dd>
                      </div>
                      {portfolio.pendingCount > 0 && (
                        <div>
                          <dt>En attente / planifiés</dt>
                          <dd>
                            {formatFcfa(portfolio.pendingValue)} ({portfolio.pendingCount})
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt>Expirés (potentiel reprise)</dt>
                        <dd>
                          {formatFcfa(portfolio.expiredValue)} ({portfolio.expiredCount})
                        </dd>
                      </div>
                      <div>
                        <dt>Tarif moyen actif</dt>
                        <dd>
                          {portfolio.avgActivePrice !== null
                            ? formatFcfa(portfolio.avgActivePrice)
                            : '—'}
                        </dd>
                      </div>
                      {portfolio.unpricedActiveCount > 0 && (
                        <div>
                          <dt>Actifs hors catalogue</dt>
                          <dd>{formatInt(portfolio.unpricedActiveCount)} sans tarif</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </div>
              </div>
            )}

            {model === 'trends' && (
              <div className="jc-model-trends">
                <div className="jc-trend-readout jc-trend-readout-priced" aria-live="polite">
                  <div className="jc-trend-readout-month">
                    <span>Mois inspecté</span>
                    <strong>
                      {monthName(selectedId)} {year}
                    </strong>
                  </div>
                  <div>
                    <span>Clients du mois</span>
                    <strong>{formatInt(analysis.month.customers)}</strong>
                    <DeltaInline delta={analysis.deltas.customers} />
                  </div>
                  <div>
                    <span>Nouveaux</span>
                    <strong>{formatInt(analysis.month.new_customers)}</strong>
                    <small>
                      {analysis.newShareRate !== null
                        ? `${formatDecimal(analysis.newShareRate)} %`
                        : '—'}
                    </small>
                  </div>
                  <div>
                    <span>Renouvellements</span>
                    <strong>{formatInt(analysis.month.renewed)}</strong>
                    <small>
                      {analysis.renewalRate !== null
                        ? `${formatDecimal(analysis.renewalRate)} %`
                        : '—'}
                    </small>
                  </div>
                  <div>
                    <span>Ventes du mois</span>
                    <strong>
                      {pricingReady && selectedPricing
                        ? `${formatCompactFcfa(selectedPricing.month.startedValue)} F`
                        : '—'}
                    </strong>
                    {pricingReady && selectedPricing ? (
                      <DeltaInline delta={selectedPricing.startedDelta} compactFcfa />
                    ) : (
                      <small>—</small>
                    )}
                  </div>
                  <div>
                    <span>Parc actif</span>
                    <strong>
                      {pricingReady && selectedPricing
                        ? `${formatCompactFcfa(selectedPricing.month.coveredValue)} F`
                        : '—'}
                    </strong>
                    <small>
                      {pricingReady && selectedPricing?.month.avgTicket
                        ? `Moy. ${formatCompactFcfa(selectedPricing.month.avgTicket)} F`
                        : '—'}
                    </small>
                  </div>
                </div>

                <div className="jc-section-block">
                  <div className="jc-section-head">
                    <div>
                      <h3>Trajectoire tarifaire mensuelle (FCFA) · {year}</h3>
                      <div className="jc-legend-items">
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-forest" aria-hidden="true" />
                          Parc actif du mois (tous les abonnements en cours)
                        </span>
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-amber" aria-hidden="true" />
                          Ventes du mois (abonnements commencés ce mois)
                        </span>
                      </div>
                    </div>
                  </div>

                  <RevenueTrendChart
                    series={pricingSeries}
                    selectedId={selectedId}
                    year={year}
                    onSelectMonth={setMonth}
                  />
                </div>

                <div className="jc-section-block">
                  <div className="jc-section-head">
                    <div>
                      <h3>Trajectoires clients mensuelles · {year}</h3>
                      <div className="jc-legend-items">
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-forest" aria-hidden="true" />
                          Clients du mois
                        </span>
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-olive" aria-hidden="true" />
                          Renouvellements
                        </span>
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-amber" aria-hidden="true" />
                          Nouveaux
                        </span>
                        {showCoveredLine && (
                          <span className="jc-legend-item">
                            <i className="jc-swatch is-line-covered" aria-hidden="true" />
                            Couverts (estim.)
                          </span>
                        )}
                        {comparePrevYear && prevYearMonths.length > 0 && (
                          <span className="jc-legend-item">
                            <i className="jc-swatch is-line-prev" aria-hidden="true" />
                            Clients {year - 1}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="jc-stats-metric-controls">
                      <button
                        type="button"
                        className="jc-stats-toggle-btn"
                        aria-pressed={showCoveredLine}
                        onClick={() => setShowCoveredLine((v) => !v)}
                      >
                        <span>Courbe couverts</span>
                      </button>
                      {prevYearMonths.length > 0 && (
                        <button
                          type="button"
                          className="jc-stats-toggle-btn"
                          aria-pressed={comparePrevYear}
                          onClick={() => setComparePrevYear((v) => !v)}
                        >
                          <TrendingUp size={14} aria-hidden="true" />
                          <span>Comparer {year - 1}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <TrendAreaChart
                    months={months}
                    prevByMonthNum={prevByMonthNum}
                    selectedId={selectedId}
                    showCovered={showCoveredLine}
                    comparePrevYear={comparePrevYear}
                    year={year}
                    onSelectMonth={setMonth}
                  />
                </div>

                <div className="jc-section-block">
                  <div className="jc-section-head">
                    <div>
                      <h3>Évolution fidélisation vs acquisition (%)</h3>
                      <div className="jc-legend-items">
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-forest" aria-hidden="true" />
                          Taux de renouvellement
                        </span>
                        <span className="jc-legend-item">
                          <i className="jc-swatch is-amber" aria-hidden="true" />
                          Part de nouveaux clients
                        </span>
                      </div>
                    </div>
                  </div>

                  <RetentionRateChart
                    months={months}
                    selectedId={selectedId}
                    onSelectMonth={setMonth}
                  />
                </div>

                <div className="jc-momentum-grid" role="group" aria-label="Dynamique mois par mois">
                  {months.map((m) => {
                    const mNum = Number(m.month.slice(5, 7));
                    const mAnalysis = snapshot ? computeMonthMetrics(snapshot.months, m.month) : null;
                    const mPrice = pricingByMonth.get(m.month);
                    const amount = mPrice
                      ? mPrice.startedValue > 0
                        ? mPrice.startedValue
                        : mPrice.coveredValue
                      : 0;
                    const isSelected = m.month === selectedId;
                    return (
                      <button
                        key={m.month}
                        type="button"
                        className="jc-momentum-cell"
                        aria-pressed={isSelected}
                        onClick={() => setMonth(mNum)}
                      >
                        <span className="jc-momentum-month">{monthName(m.month, true)}</span>
                        <strong>{formatInt(m.customers)}</strong>
                        {mAnalysis ? <DeltaInline delta={mAnalysis.deltas.customers} /> : <span>—</span>}
                        {pricingReady && amount > 0 && (
                          <span className="jc-momentum-amount">{formatCompactFcfa(amount)} F</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {model === 'ledger' && (
              <div className="jc-model-ledger">
                <div className="jc-ledger-strip" role="group" aria-label={`Synthèse clients ${year}`}>
                  <div>
                    <span>Clients cumulés ({year})</span>
                    <strong>{formatInt(annual.totalCustomerMonths)}</strong>
                    <small>Moy. {formatDecimal(annual.avgCustomersPerMonth)} / mois</small>
                  </div>
                  <div>
                    <span>Nouveaux clients</span>
                    <strong>{formatInt(annual.totalNewCustomers)}</strong>
                    <small>
                      {annual.totalCustomerMonths > 0
                        ? `${formatDecimal((annual.totalNewCustomers / annual.totalCustomerMonths) * 100)} % du total`
                        : '—'}
                    </small>
                  </div>
                  <div>
                    <span>Renouvellements</span>
                    <strong>{formatInt(annual.totalRenewed)}</strong>
                    <small>
                      {annual.avgRenewalRate !== null
                        ? `Taux moyen ${formatDecimal(annual.avgRenewalRate)} %`
                        : '—'}
                    </small>
                  </div>
                  <div>
                    <span>Couverture moyenne</span>
                    <strong>{formatDecimal(annual.avgCoveredPerMonth)}</strong>
                    <small>
                      {yoy && yoy.ytdPercent !== null
                        ? `Cumul vs ${yoy.previousYear} : ${yoy.ytdPercent > 0 ? '+' : ''}${formatDecimal(yoy.ytdPercent)} %`
                        : 'Clients actifs / mois'}
                    </small>
                  </div>
                </div>

                <div
                  className="jc-ledger-strip"
                  role="group"
                  aria-label={`Synthèse tarifaire ${year} en FCFA`}
                >
                  <div>
                    <span>Ventes cumulées ({year})</span>
                    <strong>
                      {pricingReady ? formatFcfa(annualPricing.totalStartedValue) : '—'}
                    </strong>
                    <small>
                      {pricingReady
                        ? `Moy. ${formatFcfa(annualPricing.avgMonthlyStartedValue)} / mois`
                        : 'Chargement…'}
                    </small>
                  </div>
                  <div>
                    <span>Parc actif moyen</span>
                    <strong>
                      {pricingReady ? formatFcfa(annualPricing.avgMonthlyCoveredValue) : '—'}
                    </strong>
                    <small>Abonnements en cours / mois</small>
                  </div>
                  <div>
                    <span>Portefeuille actif aujourd’hui</span>
                    <strong>{pricingReady ? formatFcfa(portfolio.activeValue) : '—'}</strong>
                    <small>
                      {pricingReady
                        ? `${portfolio.activeCount} actif${portfolio.activeCount > 1 ? 's' : ''}${
                            portfolio.dueSoonValue > 0
                              ? ` · ${formatCompactFcfa(portfolio.dueSoonValue)} F sous 7 j`
                              : ''
                          }`
                        : 'Abonnements actifs'}
                    </small>
                  </div>
                  <div>
                    <span>Panier moyen ({year})</span>
                    <strong>
                      {pricingReady && annualPricing.avgTicket
                        ? formatFcfa(annualPricing.avgTicket)
                        : '—'}
                    </strong>
                    <small>
                      {pricingReady && portfolio.expiredValue > 0
                        ? `Expirés : ${formatFcfa(portfolio.expiredValue)}`
                        : 'Tarifs catalogue'}
                    </small>
                  </div>
                </div>

                <div className="jc-stats-table-wrap">
                  <table className="jc-stats-table">
                    <thead>
                      <tr>
                        <th>Mois</th>
                        <th className="is-num">Clients</th>
                        <th className="is-num">Évolution</th>
                        <th className="is-num">Nouveaux</th>
                        <th className="is-num">Renouv.</th>
                        <th className="is-num">Taux renouv.</th>
                        <th>Répartition</th>
                        <th className="is-num">Ventes (FCFA)</th>
                        <th className="is-num">Parc actif</th>
                        <th className="is-num">Panier moy.</th>
                        <th className="is-num">Couverts</th>
                        {prevYearMonths.length > 0 && <th className="is-num">{year - 1}</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {months.map((m) => {
                        const mNum = Number(m.month.slice(5, 7));
                        const mAnalysis = snapshot
                          ? computeMonthMetrics(snapshot.months, m.month)
                          : null;
                        const mPrice = pricingByMonth.get(m.month);
                        const prevM = prevByMonthNum.get(mNum);
                        const isSelected = m.month === selectedId;
                        const renW =
                          m.customers > 0
                            ? Math.min(100, Math.round((m.renewed / m.customers) * 100))
                            : 0;
                        const newW =
                          m.customers > 0
                            ? Math.min(100 - renW, Math.round((m.new_customers / m.customers) * 100))
                            : 0;

                        return (
                          <tr
                            key={m.month}
                            className={isSelected ? 'is-selected' : undefined}
                            onClick={() => setMonth(mNum)}
                          >
                            <td>
                              <button
                                type="button"
                                className="jc-table-month-btn"
                                onClick={() => setMonth(mNum)}
                              >
                                {monthName(m.month)}
                              </button>
                            </td>
                            <td className="is-num">
                              <strong>{formatInt(m.customers)}</strong>
                            </td>
                            <td className="is-num">
                              {mAnalysis ? <DeltaInline delta={mAnalysis.deltas.customers} /> : '—'}
                            </td>
                            <td className="is-num">{formatInt(m.new_customers)}</td>
                            <td className="is-num">{formatInt(m.renewed)}</td>
                            <td className="is-num">
                              {mAnalysis?.renewalRate !== null &&
                              mAnalysis?.renewalRate !== undefined
                                ? `${formatDecimal(mAnalysis.renewalRate)} %`
                                : '—'}
                            </td>
                            <td>
                              <svg
                                className="jc-ledger-mix-bar"
                                viewBox="0 0 100 8"
                                preserveAspectRatio="none"
                                aria-hidden="true"
                              >
                                <rect x="0" y="0" width="100" height="8" rx="2" className="jc-bar-bg" />
                                {renW > 0 && (
                                  <rect
                                    x="0"
                                    y="0"
                                    width={renW}
                                    height="8"
                                    rx="2"
                                    className="jc-bar-fill-main"
                                  />
                                )}
                                {newW > 0 && (
                                  <rect
                                    x={renW}
                                    y="0"
                                    width={newW}
                                    height="8"
                                    rx="2"
                                    className="jc-bar-fill-amber"
                                  />
                                )}
                              </svg>
                            </td>
                            <td className="is-num">
                              <strong>
                                {pricingReady && mPrice ? formatFcfa(mPrice.startedValue) : '—'}
                              </strong>
                            </td>
                            <td className="is-num">
                              {pricingReady && mPrice ? formatFcfa(mPrice.coveredValue) : '—'}
                            </td>
                            <td className="is-num">
                              {pricingReady && mPrice?.avgTicket
                                ? formatFcfa(mPrice.avgTicket)
                                : '—'}
                            </td>
                            <td className="is-num">{formatInt(m.covered)}</td>
                            {prevYearMonths.length > 0 && (
                              <td className="is-num">
                                {prevM ? formatInt(prevM.customers) : '—'}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th>Total / Moyenne {year}</th>
                        <th className="is-num">{formatInt(annual.totalCustomerMonths)}</th>
                        <th className="is-num">Moy. {formatDecimal(annual.avgCustomersPerMonth)}</th>
                        <th className="is-num">{formatInt(annual.totalNewCustomers)}</th>
                        <th className="is-num">{formatInt(annual.totalRenewed)}</th>
                        <th className="is-num">
                          {annual.avgRenewalRate !== null
                            ? `${formatDecimal(annual.avgRenewalRate)} %`
                            : '—'}
                        </th>
                        <th aria-hidden="true" />
                        <th className="is-num">
                          {pricingReady ? formatFcfa(annualPricing.totalStartedValue) : '—'}
                        </th>
                        <th className="is-num">
                          {pricingReady
                            ? `Moy. ${formatFcfa(annualPricing.avgMonthlyCoveredValue)}`
                            : '—'}
                        </th>
                        <th className="is-num">
                          {pricingReady && annualPricing.avgTicket
                            ? formatFcfa(annualPricing.avgTicket)
                            : '—'}
                        </th>
                        <th className="is-num">Moy. {formatDecimal(annual.avgCoveredPerMonth)}</th>
                        {prevYearMonths.length > 0 && (
                          <th className="is-num">
                            {yoy ? formatInt(yoy.ytdPreviousCustomers) : '—'}
                          </th>
                        )}
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {quarters.length > 0 && (
                  <div className="jc-stats-table-wrap">
                    <table className="jc-stats-table">
                      <thead>
                        <tr>
                          <th>Trimestre</th>
                          <th>Période</th>
                          <th className="is-num">Clients cumulés</th>
                          <th className="is-num">Moy. / mois</th>
                          <th className="is-num">Nouveaux</th>
                          <th className="is-num">Renouvellements</th>
                          <th className="is-num">Taux renouv.</th>
                          <th className="is-num">Couverts (moy.)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {quarters.map((q) => (
                          <tr key={q.quarter}>
                            <td>
                              <strong>{q.label}</strong>
                            </td>
                            <td>{q.rangeLabel}</td>
                            <td className="is-num">
                              <strong>{formatInt(q.totalCustomerMonths)}</strong>
                            </td>
                            <td className="is-num">{formatDecimal(q.avgCustomers)}</td>
                            <td className="is-num">{formatInt(q.totalNewCustomers)}</td>
                            <td className="is-num">{formatInt(q.totalRenewed)}</td>
                            <td className="is-num">
                              {q.renewalRate !== null ? `${formatDecimal(q.renewalRate)} %` : '—'}
                            </td>
                            <td className="is-num">{formatDecimal(q.avgCovered)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <details className="jc-customer-stats-method">
              <summary>Comment sont calculés les indicateurs clients et tarifaires ?</summary>
              <p>
                Clients du mois : périodes débutant pendant le mois, y compris les renouvellements.
                Nouveaux : première période connue du client. Renouvellements : période liée à une
                précédente. Clients couverts : au moins une période activée chevauchant le mois
                (estimation ; ne reconstitue pas les suspensions historiques). Les périodes annulées
                et futures ne sont pas incluses.
              </p>
              <p>
                Valorisation tarifaire (FCFA) : calculée exclusivement à partir des tarifs catalogue
                associés aux abonnements du registre V2 (et, à défaut, par correspondance avec la
                grille tarifaire officielle du catalogue JC Store — sans module de paiement direct).
                La valeur démarrée cumule les abonnements dont la période débute pendant le mois ;
                la valeur active cumule les abonnements couvrant le mois ; le portefeuille actif
                correspond aux abonnements actuellement actifs ou à échéance sous 7 jours.
              </p>
            </details>
          </>
        )}
      </section>

      <StoreConversions client={client} revision={revision} />
    </div>
  );
}
