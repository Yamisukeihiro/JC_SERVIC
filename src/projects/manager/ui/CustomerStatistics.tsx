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
  MiniSparkArea,
  RetentionDonut,
  RetentionRateChart,
  TrendAreaChart,
  VerticalColumnChart,
} from './CustomerStatisticsCharts';
import { StoreConversions } from './StoreConversions';
import './customer-statistics.css';

const formatInt = (n: number) => Math.round(n).toLocaleString('fr-FR');
const formatDecimal = (n: number, digits = 1) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: digits });

const monthName = (id: string, short = false) =>
  new Intl.DateTimeFormat('fr-FR', {
    month: short ? 'short' : 'long',
    timeZone: 'UTC',
  }).format(new Date(id + '-01T00:00:00Z'));

const METRIC_LABELS: Record<CustomerMetricKey, string> = {
  customers: 'Clients du mois',
  new_customers: 'Nouveaux',
  renewed: 'Renouvellements',
  covered: 'Couverts',
};

type StatisticsModel = 'executive' | 'trends' | 'ledger';

function DeltaInline({ delta, suffix = '' }: { delta: MetricDelta; suffix?: string }) {
  if (delta.diff === null) {
    return <span className="jc-stat-delta is-neutral">—</span>;
  }
  const positive = delta.diff > 0;
  const negative = delta.diff < 0;
  const tone = positive ? 'is-up' : negative ? 'is-down' : 'is-neutral';
  const sign = positive ? '+' : '';
  const Icon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;

  return (
    <span className={`jc-stat-delta ${tone}`}>
      <Icon size={13} aria-hidden="true" />
      <span>
        {sign}
        {formatInt(delta.diff)}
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
  const [metric, setMetric] = useState<CustomerMetricKey>('customers');
  const [comparePrevYear, setComparePrevYear] = useState(false);
  const [showCoveredLine, setShowCoveredLine] = useState(true);

  const [snapshot, setSnapshot] = useState<CustomerStatsSnapshot | null>(null);
  const [prevYearSnapshot, setPrevYearSnapshot] = useState<CustomerStatsSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    let live = true;
    setSnapshot(null);
    setPrevYearSnapshot(null);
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

  const maxQuarterTotal = useMemo(
    () => Math.max(1, ...quarters.map((q) => q.totalCustomerMonths)),
    [quarters]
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
    const csv = buildStatisticsCsv(year, months);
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
        aria-label="Statistiques mensuelles des clients"
      >
        <header className="jc-customer-stats-head">
          <div className="jc-stats-title-block">
            <h2>Statistiques clients · {year}</h2>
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
              <span>Registre abonnements V2</span>
            </p>
          </div>
          <div className="jc-stats-head-actions">
            <button
              type="button"
              disabled={!months.length}
              onClick={exportCsv}
              title="Exporter les données mensuelles au format CSV"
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

                <div className="jc-section-block">
                  <div className="jc-section-head">
                    <div>
                      <h3>
                        Évolution mensuelle · {METRIC_LABELS[metric]} ({year})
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
                        ) : (
                          <span className="jc-legend-item">
                            <i className="jc-swatch is-forest" aria-hidden="true" />
                            {METRIC_LABELS[metric]} {year}
                          </span>
                        )}
                        {comparePrevYear && prevYearMonths.length > 0 && (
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
                        {(Object.keys(METRIC_LABELS) as CustomerMetricKey[]).map((key) => (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={metric === key}
                            onClick={() => setMetric(key)}
                          >
                            {METRIC_LABELS[key]}
                          </button>
                        ))}
                      </div>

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

                  <VerticalColumnChart
                    months={months}
                    prevByMonthNum={prevByMonthNum}
                    metric={metric}
                    selectedId={selectedId}
                    comparePrevYear={comparePrevYear}
                    year={year}
                    onSelectMonth={setMonth}
                  />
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
                        <dt>Cumul nouveaux clients</dt>
                        <dd>{formatInt(annual.totalNewCustomers)}</dd>
                      </div>
                      <div>
                        <dt>Cumul renouvellements</dt>
                        <dd>{formatInt(annual.totalRenewed)}</dd>
                      </div>
                      <div>
                        <dt>Meilleur mois</dt>
                        <dd>
                          {annual.bestMonth
                            ? `${monthName(annual.bestMonth.month)} · ${formatInt(annual.bestMonth.customers)}`
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt>Mois le plus calme</dt>
                        <dd>
                          {annual.lowestMonth
                            ? `${monthName(annual.lowestMonth.month)} · ${formatInt(annual.lowestMonth.customers)}`
                            : '—'}
                        </dd>
                      </div>
                      {yoy && yoy.ytdPreviousCustomers > 0 && (
                        <div>
                          <dt>Cumul à date vs {yoy.previousYear}</dt>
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
              </div>
            )}

            {model === 'trends' && (
              <div className="jc-model-trends">
                <div className="jc-trend-readout" aria-live="polite">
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
                    <span>Clients couverts</span>
                    <strong>{formatInt(analysis.month.covered)}</strong>
                    <DeltaInline delta={analysis.deltas.covered} />
                  </div>
                </div>

                <div className="jc-section-block">
                  <div className="jc-section-head">
                    <div>
                      <h3>Trajectoires mensuelles · {year}</h3>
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
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {model === 'ledger' && (
              <div className="jc-model-ledger">
                <div className="jc-ledger-strip" role="group" aria-label={`Synthèse ${year}`}>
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

                <div className="jc-stats-table-wrap">
                  <table className="jc-stats-table">
                    <thead>
                      <tr>
                        <th>Mois</th>
                        <th className="is-num">Clients</th>
                        <th className="is-num">Évolution</th>
                        <th className="is-num">Nouveaux</th>
                        <th className="is-num">Renouvellements</th>
                        <th className="is-num">Taux renouv.</th>
                        <th>Répartition</th>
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
              <summary>Comment sont calculés les indicateurs ?</summary>
              <p>
                Clients du mois : périodes débutant pendant le mois, y compris les renouvellements.
                Nouveaux : première période connue du client. Renouvellements : période liée à une
                précédente. Clients couverts : au moins une période activée chevauchant le mois
                (estimation ; ne reconstitue pas les suspensions historiques). Les périodes annulées
                et futures ne sont pas incluses. L’historique archivé reste compté. Chaque client
                est compté une seule fois par indicateur, même avec plusieurs abonnements. Les
                données peuvent évoluer après correction de dates ou import.
              </p>
            </details>
          </>
        )}
      </section>

      <StoreConversions client={client} revision={revision} />
    </div>
  );
}
