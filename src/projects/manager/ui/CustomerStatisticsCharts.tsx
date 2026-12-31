import { useId, useState, type KeyboardEvent } from 'react';
import {
  computeNiceAxisTicks,
  type CustomerMetricKey,
  type CustomerStatsMonth,
} from '../domain/customerStatistics';
import { resolveNetMarginChartValue } from '../domain/statisticsPricing';
import {
  buildDonutBreakdown,
  buildSmoothAreaPath,
  buildSmoothSplinePath,
  computeSeriesAverage,
  type ChartPoint,
} from '../domain/statisticsChartMath';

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

const compactAmount = (val: number) => {
  const abs = Math.abs(val);
  const sign = val < 0 ? '−' : '';
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
  }
  if (abs >= 10_000) {
    return `${sign}${Math.round(abs / 1_000).toLocaleString('fr-FR')} k`;
  }
  return `${sign}${formatInt(abs)}`;
};

const compactSigned = (val: number) => {
  const abs = Math.abs(val);
  const prefix = val > 0 ? '+' : val < 0 ? '−' : '';
  if (abs >= 1_000_000) {
    return `${prefix}${(abs / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
  }
  if (abs >= 10_000) {
    return `${prefix}${Math.round(abs / 1_000).toLocaleString('fr-FR')} k`;
  }
  return `${prefix}${formatInt(abs)}`;
};

const shortMonth = (id: string) =>
  new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })
    .format(new Date(id + '-01T00:00:00Z'))
    .replace(/\.$/, '');

const fullMonthLabel = (id: string) => {
  const raw = new Intl.DateTimeFormat('fr-FR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(id + '-01T00:00:00Z'));
  return raw.charAt(0).toUpperCase() + raw.slice(1);
};

function tooltipAlignClass(idx: number, total: number): string {
  if (total <= 1) return 'is-align-center';
  const ratio = idx / (total - 1);
  if (ratio <= 0.3) return 'is-align-left';
  if (ratio >= 0.7) return 'is-align-right';
  return 'is-align-center';
}

function handleInteractiveKeyDown(e: KeyboardEvent<Element>, onSelect: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    onSelect();
  }
}

/**
 * 1. Smooth Spline Area Chart — Customers (Total + Renewals dashed trendline + average reference).
 */
export function CustomersAreaChart({
  months,
  prevByMonthNum,
  metric,
  selectedId,
  comparePrevYear,
  year,
  onSelectMonth,
}: {
  months: readonly CustomerStatsMonth[];
  prevByMonthNum: ReadonlyMap<number, CustomerStatsMonth>;
  metric: CustomerMetricKey;
  selectedId: string;
  comparePrevYear: boolean;
  year: number;
  onSelectMonth: (monthNum: number) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradId = useId().replace(/:/g, '');

  const width = 760;
  const height = 282;
  const padLeft = 44;
  const padRight = 22;
  const padTop = 30;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const rawMax = months.reduce((acc, m) => {
    const mNum = Number(m.month.slice(5, 7));
    const prevVal =
      comparePrevYear && prevByMonthNum.has(mNum) ? prevByMonthNum.get(mNum)![metric] : 0;
    return Math.max(acc, m[metric], prevVal);
  }, 0);

  const ticks = computeNiceAxisTicks(rawMax, 4);
  const axisMax = Math.max(1, ticks[ticks.length - 1]);
  const slotW = plotW / Math.max(1, months.length);
  const baselineY = padTop + plotH;
  const yPos = (value: number) => padTop + plotH - (Math.max(0, value) / axisMax) * plotH;

  const mainPoints: ChartPoint[] = months.map((m, idx) => ({
    x: padLeft + slotW * idx + slotW / 2,
    y: yPos(m[metric]),
  }));

  const renewedPoints: ChartPoint[] =
    metric === 'customers'
      ? months.map((m, idx) => ({
          x: padLeft + slotW * idx + slotW / 2,
          y: yPos(m.renewed),
        }))
      : [];

  const mainSpline = buildSmoothSplinePath(mainPoints);
  const mainArea = buildSmoothAreaPath(mainPoints, baselineY);
  const renewedSpline = buildSmoothSplinePath(renewedPoints);

  const avgVal = computeSeriesAverage(
    months.map((m) => m[metric]),
    true
  );
  const avgY = avgVal !== null && rawMax > 0 ? yPos(avgVal) : null;

  const prevPoints =
    comparePrevYear && prevByMonthNum.size > 0
      ? months
          .map((m, idx) => {
            const mNum = Number(m.month.slice(5, 7));
            const prev = prevByMonthNum.get(mNum);
            if (!prev) return null;
            return {
              x: padLeft + slotW * idx + slotW / 2,
              y: yPos(prev[metric]),
              month: m.month,
            };
          })
          .filter((p): p is NonNullable<typeof p> => p !== null)
      : [];
  const prevSpline = buildSmoothSplinePath(prevPoints);

  const activeItem =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < months.length
      ? months[hoveredIdx]
      : null;

  return (
    <div className="jc-svg-chart-shell" onMouseLeave={() => setHoveredIdx(null)}>
      {activeItem && hoveredIdx !== null && (
        <div
          className={`jc-chart-tooltip ${tooltipAlignClass(hoveredIdx, months.length)}`}
          role="status"
          aria-live="polite"
        >
          <div className="jc-chart-tooltip-head">
            <strong>{fullMonthLabel(activeItem.month)}</strong>
            <span>{formatInt(activeItem.customers)} clients</span>
          </div>
          <dl className="jc-chart-tooltip-grid">
            <div>
              <dt>Renouvellements</dt>
              <dd>
                {formatInt(activeItem.renewed)}
                {activeItem.customers > 0
                  ? ` (${formatDecimal((activeItem.renewed / activeItem.customers) * 100, 0)} %)`
                  : ''}
              </dd>
            </div>
            <div>
              <dt>Nouveaux clients</dt>
              <dd>{formatInt(activeItem.new_customers)}</dd>
            </div>
            <div>
              <dt>Abonnements couverts</dt>
              <dd>{formatInt(activeItem.covered)}</dd>
            </div>
          </dl>
        </div>
      )}

      <svg
        className="jc-vchart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Courbe mensuelle des clients ${year}`}
      >
        <defs>
          <linearGradient id={`area-forest-${gradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--jc-chart-forest)" stopOpacity="0.26" />
            <stop offset="82%" stopColor="var(--jc-chart-forest)" stopOpacity="0.04" />
            <stop offset="100%" stopColor="var(--jc-chart-forest)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {ticks.map((tick) => {
          const y = yPos(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                className={tick === 0 ? 'jc-axis-baseline' : 'jc-axis-grid'}
              />
              <text x={padLeft - 10} y={y + 4} textAnchor="end" className="jc-axis-label">
                {formatInt(tick)}
              </text>
            </g>
          );
        })}

        {avgY !== null && avgVal !== null && (
          <g className="jc-avg-ref-group" aria-hidden="true">
            <line
              x1={padLeft}
              y1={avgY}
              x2={width - padRight}
              y2={avgY}
              className="jc-avg-ref-line"
            />
            <rect
              x={padLeft + 6}
              y={Math.max(padTop + 2, avgY - 17)}
              width={66}
              height={16}
              rx={4}
              className="jc-avg-ref-bg"
            />
            <text
              x={padLeft + 11}
              y={Math.max(padTop + 13, avgY - 5)}
              textAnchor="start"
              className="jc-avg-ref-label"
            >
              Moy. {formatDecimal(avgVal, 1)}
            </text>
          </g>
        )}

        {mainArea && <path d={mainArea} fill={`url(#area-forest-${gradId})`} />}

        {prevSpline && <path d={prevSpline} className="jc-yoy-line" fill="none" />}

        {renewedSpline && (
          <path d={renewedSpline} className="jc-spline-secondary-amber" fill="none" />
        )}

        {mainSpline && <path d={mainSpline} className="jc-spline-main-forest" fill="none" />}

        {months.map((m, idx) => {
          const mNum = Number(m.month.slice(5, 7));
          const pt = mainPoints[idx];
          const val = m[metric];
          const isSelected = m.month === selectedId;
          const isHovered = hoveredIdx === idx;
          const showLabel = isSelected || isHovered || (months.length <= 8 && val > 0);

          return (
            <g
              key={m.month}
              className={isSelected ? 'jc-vbar-group is-selected' : 'jc-vbar-group'}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${fullMonthLabel(m.month)} : ${formatInt(val)} clients (${formatInt(m.renewed)} renouvellements, ${formatInt(m.new_customers)} nouveaux)`}
              onClick={() => onSelectMonth(mNum)}
              onKeyDown={(e) => handleInteractiveKeyDown(e, () => onSelectMonth(mNum))}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
            >
              <rect
                x={padLeft + slotW * idx + 2}
                y={padTop - 10}
                width={Math.max(4, slotW - 4)}
                height={plotH + 14}
                rx={8}
                className={isSelected ? 'jc-spline-hit is-selected' : 'jc-spline-hit'}
              />

              {(isHovered || isSelected) && (
                <line
                  x1={pt.x}
                  y1={padTop}
                  x2={pt.x}
                  y2={baselineY}
                  className={isSelected ? 'jc-crosshair-line is-selected' : 'jc-crosshair-line'}
                />
              )}

              {metric === 'customers' && m.renewed > 0 && (isHovered || isSelected) && (
                <circle
                  cx={renewedPoints[idx].x}
                  cy={renewedPoints[idx].y}
                  r={3.5}
                  className="jc-node-dot is-amber"
                />
              )}

              {(isSelected || isHovered) && (
                <circle cx={pt.x} cy={pt.y} r={9.5} className="jc-node-halo is-forest" />
              )}

              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected || isHovered ? 5.2 : 3.6}
                className={
                  isSelected || isHovered
                    ? 'jc-node-dot is-forest is-active'
                    : 'jc-node-dot is-forest'
                }
              />

              {showLabel && (
                <text
                  x={pt.x}
                  y={Math.max(16, pt.y - 14)}
                  textAnchor="middle"
                  className={isSelected || isHovered ? 'jc-vbar-value is-selected' : 'jc-vbar-value'}
                >
                  {formatInt(val)}
                </text>
              )}

              <text
                x={pt.x}
                y={height - 10}
                textAnchor="middle"
                className={isSelected ? 'jc-xaxis-label is-selected' : 'jc-xaxis-label'}
              >
                {shortMonth(m.month)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * 1b. Smooth Spline Area Chart — Monthly Sales (FCFA) with warm amber gradient & average line.
 */
export function RevenueAreaChart({
  series,
  field,
  selectedId,
  year,
  onSelectMonth,
}: {
  series: readonly {
    month: string;
    startedValue: number;
    coveredValue: number;
    startedCount?: number;
    annualSales?: number;
    normalizedCoveredValue?: number;
  }[];
  field: 'startedValue' | 'coveredValue';
  selectedId: string;
  year: number;
  onSelectMonth: (monthNum: number) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradId = useId().replace(/:/g, '');

  const width = 760;
  const height = 282;
  const padLeft = 58;
  const padRight = 22;
  const padTop = 30;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const rawMax = series.reduce((acc, m) => Math.max(acc, m[field]), 0);
  const ticks = computeNiceAxisTicks(rawMax, 4);
  const axisMax = Math.max(1, ticks[ticks.length - 1]);
  const slotW = plotW / Math.max(1, series.length);
  const baselineY = padTop + plotH;
  const yPos = (value: number) => padTop + plotH - (Math.max(0, value) / axisMax) * plotH;

  const pts: ChartPoint[] = series.map((m, idx) => ({
    x: padLeft + slotW * idx + slotW / 2,
    y: yPos(m[field]),
  }));

  const splinePath = buildSmoothSplinePath(pts);
  const areaPath = buildSmoothAreaPath(pts, baselineY);

  const avgVal = computeSeriesAverage(
    series.map((m) => m[field]),
    true
  );
  const avgY = avgVal !== null && rawMax > 0 ? yPos(avgVal) : null;

  const activeItem =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < series.length
      ? series[hoveredIdx]
      : null;

  return (
    <div className="jc-svg-chart-shell" onMouseLeave={() => setHoveredIdx(null)}>
      {activeItem && hoveredIdx !== null && (
        <div
          className={`jc-chart-tooltip ${tooltipAlignClass(hoveredIdx, series.length)}`}
          role="status"
          aria-live="polite"
        >
          <div className="jc-chart-tooltip-head">
            <strong>{fullMonthLabel(activeItem.month)}</strong>
            <span>{formatFcfa(activeItem[field])}</span>
          </div>
          <dl className="jc-chart-tooltip-grid">
            {activeItem.startedCount !== undefined && (
              <div>
                <dt>Abonnements démarrés</dt>
                <dd>{formatInt(activeItem.startedCount)}</dd>
              </div>
            )}
            {(activeItem.annualSales ?? 0) > 0 && (
              <div>
                <dt>Dont ventes annuelles</dt>
                <dd>{formatFcfa(activeItem.annualSales ?? 0)}</dd>
              </div>
            )}
            {(activeItem.normalizedCoveredValue ?? 0) > 0 && (
              <div>
                <dt>Revenu récurrent</dt>
                <dd>{formatFcfa(activeItem.normalizedCoveredValue ?? 0)}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      <svg
        className="jc-vchart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Courbe des ventes mensuelles ${year} en FCFA`}
      >
        <defs>
          <linearGradient id={`area-amber-${gradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--jc-amber)" stopOpacity="0.30" />
            <stop offset="82%" stopColor="var(--jc-amber)" stopOpacity="0.05" />
            <stop offset="100%" stopColor="var(--jc-amber)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {ticks.map((tick) => {
          const y = yPos(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                className={tick === 0 ? 'jc-axis-baseline' : 'jc-axis-grid'}
              />
              <text x={padLeft - 10} y={y + 4} textAnchor="end" className="jc-axis-label">
                {compactAmount(tick)}
              </text>
            </g>
          );
        })}

        {avgY !== null && avgVal !== null && (
          <g className="jc-avg-ref-group" aria-hidden="true">
            <line
              x1={padLeft}
              y1={avgY}
              x2={width - padRight}
              y2={avgY}
              className="jc-avg-ref-line"
            />
            <rect
              x={padLeft + 6}
              y={Math.max(padTop + 2, avgY - 17)}
              width={74}
              height={16}
              rx={4}
              className="jc-avg-ref-bg"
            />
            <text
              x={padLeft + 11}
              y={Math.max(padTop + 13, avgY - 5)}
              textAnchor="start"
              className="jc-avg-ref-label"
            >
              Moy. {compactAmount(avgVal)}
            </text>
          </g>
        )}

        {areaPath && <path d={areaPath} fill={`url(#area-amber-${gradId})`} />}
        {splinePath && <path d={splinePath} className="jc-spline-main-amber" fill="none" />}

        {series.map((m, idx) => {
          const mNum = Number(m.month.slice(5, 7));
          const pt = pts[idx];
          const val = m[field];
          const isSelected = m.month === selectedId;
          const isHovered = hoveredIdx === idx;
          const showLabel = isSelected || isHovered || (series.length <= 8 && val > 0);

          return (
            <g
              key={m.month}
              className={isSelected ? 'jc-vbar-group is-selected' : 'jc-vbar-group'}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${fullMonthLabel(m.month)} : ${formatFcfa(val)}`}
              onClick={() => onSelectMonth(mNum)}
              onKeyDown={(e) => handleInteractiveKeyDown(e, () => onSelectMonth(mNum))}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
            >
              <rect
                x={padLeft + slotW * idx + 2}
                y={padTop - 10}
                width={Math.max(4, slotW - 4)}
                height={plotH + 14}
                rx={8}
                className={isSelected ? 'jc-spline-hit is-selected' : 'jc-spline-hit'}
              />

              {(isHovered || isSelected) && (
                <line
                  x1={pt.x}
                  y1={padTop}
                  x2={pt.x}
                  y2={baselineY}
                  className={isSelected ? 'jc-crosshair-line is-selected' : 'jc-crosshair-line'}
                />
              )}

              {(isSelected || isHovered) && (
                <circle cx={pt.x} cy={pt.y} r={9.5} className="jc-node-halo is-amber" />
              )}

              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected || isHovered ? 5.2 : 3.6}
                className={
                  isSelected || isHovered
                    ? 'jc-node-dot is-amber is-active'
                    : 'jc-node-dot is-amber'
                }
              />

              {showLabel && (
                <text
                  x={pt.x}
                  y={Math.max(16, pt.y - 14)}
                  textAnchor="middle"
                  className={isSelected || isHovered ? 'jc-vbar-value is-selected' : 'jc-vbar-value'}
                >
                  {compactAmount(val)}
                </text>
              )}

              <text
                x={pt.x}
                y={height - 10}
                textAnchor="middle"
                className={isSelected ? 'jc-xaxis-label is-selected' : 'jc-xaxis-label'}
              >
                {shortMonth(m.month)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * 2. Financial Combo Chart — Paired subtle bars (Revenue & Supplier Costs) + smooth Net Profit curve.
 * Shows immediately WHY monthly margin goes up or down.
 */
export function FinancialComboChart({
  series,
  selectedId,
  year,
  onSelectMonth,
}: {
  series: readonly {
    month: string;
    normalizedCoveredValue: number;
    annualSales?: number;
    supplierCost: number;
    netMargin: number | null;
    marginPercent?: number | null;
    hasSupplierCost: boolean;
  }[];
  selectedId: string;
  year: number;
  onSelectMonth: (monthNum: number) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradId = useId().replace(/:/g, '');

  const width = 760;
  const height = 296;
  const padLeft = 62;
  const padRight = 22;
  const padTop = 30;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const hasCosts = series.some((m) => m.hasSupplierCost && m.netMargin !== null);
  const resolvedPoints = series.map((m) => resolveNetMarginChartValue(m, hasCosts));

  const allValues: number[] = [0];
  for (let i = 0; i < series.length; i++) {
    const res = resolvedPoints[i];
    allValues.push(res.totalRevenue, res.value);
    if (hasCosts) allValues.push(series[i].supplierCost);
  }
  const rawMax = Math.max(0, ...allValues);
  const rawMin = Math.min(0, ...allValues);

  const posTicks = rawMax > 0 ? computeNiceAxisTicks(rawMax, rawMin < 0 ? 3 : 4) : [0];
  const negTicks = rawMin < 0 ? computeNiceAxisTicks(Math.abs(rawMin), rawMax > 0 ? 2 : 4) : [0];
  const axisMax = rawMax > 0 ? Math.max(1, posTicks[posTicks.length - 1]) : rawMin < 0 ? 0 : 1000;
  const axisMin = rawMin < 0 ? -Math.max(1, negTicks[negTicks.length - 1]) : 0;
  const totalSpan = Math.max(1, axisMax - axisMin);

  const yPos = (value: number) => padTop + ((axisMax - value) / totalSpan) * plotH;
  const zeroY = yPos(0);

  const allTicks = Array.from(
    new Set([
      ...negTicks.filter((t) => t > 0).map((t) => -t),
      0,
      ...posTicks.filter((t) => t > 0),
    ])
  ).sort((a, b) => a - b);

  const slotW = plotW / Math.max(1, series.length);
  const pairBarW = Math.min(16, Math.max(7, slotW * 0.24));
  const pairGap = 3;

  const curvePts: ChartPoint[] = series.map((_, idx) => ({
    x: padLeft + slotW * idx + slotW / 2,
    y: yPos(resolvedPoints[idx].value),
  }));

  const curveSpline = buildSmoothSplinePath(curvePts);
  const revenueOnlyArea = !hasCosts ? buildSmoothAreaPath(curvePts, zeroY) : '';

  const activeItem =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < series.length
      ? series[hoveredIdx]
      : null;
  const activeResolved =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < resolvedPoints.length
      ? resolvedPoints[hoveredIdx]
      : null;

  return (
    <div className="jc-svg-chart-shell" onMouseLeave={() => setHoveredIdx(null)}>
      {activeItem && activeResolved && hoveredIdx !== null && (
        <div
          className={`jc-chart-tooltip ${tooltipAlignClass(hoveredIdx, series.length)}`}
          role="status"
          aria-live="polite"
        >
          <div className="jc-chart-tooltip-head">
            <strong>{fullMonthLabel(activeItem.month)}</strong>
            <span
              className={
                hasCosts
                  ? activeResolved.value < 0
                    ? 'is-danger'
                    : activeResolved.value > 0
                      ? 'is-ok'
                      : undefined
                  : undefined
              }
            >
              {hasCosts
                ? activeResolved.hasValue
                  ? formatSignedFcfa(activeResolved.value)
                  : '—'
                : formatFcfa(activeResolved.totalRevenue)}
            </span>
          </div>
          <dl className="jc-chart-tooltip-grid">
            <div>
              <dt>Revenu total</dt>
              <dd>{formatFcfa(activeResolved.totalRevenue)}</dd>
            </div>
            {(activeItem.annualSales ?? 0) > 0 && (
              <div>
                <dt>Dont ventes annuelles</dt>
                <dd>{formatFcfa(activeItem.annualSales ?? 0)}</dd>
              </div>
            )}
            {hasCosts && (
              <div>
                <dt>Coût d’achat</dt>
                <dd>{formatFcfa(activeItem.supplierCost)}</dd>
              </div>
            )}
            {hasCosts &&
              activeItem.marginPercent !== null &&
              activeItem.marginPercent !== undefined && (
                <div>
                  <dt>Taux de marge</dt>
                  <dd>{formatDecimal(activeItem.marginPercent)} %</dd>
                </div>
              )}
          </dl>
        </div>
      )}

      <svg
        className="jc-vchart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={
          hasCosts
            ? `Graphique combiné revenus, coûts et bénéfice net ${year} en FCFA`
            : `Courbe du revenu mensuel ${year} en FCFA`
        }
      >
        <defs>
          <linearGradient id={`area-combo-${gradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--jc-chart-forest)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--jc-chart-forest)" stopOpacity="0" />
          </linearGradient>
          <linearGradient
            id={`stroke-combo-${gradId}`}
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1={padTop}
            x2="0"
            y2={padTop + plotH}
          >
            <stop
              offset={`${Math.max(0, Math.min(100, ((zeroY - padTop) / Math.max(1, plotH)) * 100)).toFixed(2)}%`}
              stopColor="var(--jc-chart-forest)"
            />
            <stop
              offset={`${Math.max(0, Math.min(100, ((zeroY - padTop) / Math.max(1, plotH)) * 100)).toFixed(2)}%`}
              stopColor="var(--jc-chart-danger)"
            />
          </linearGradient>
        </defs>

        {allTicks.map((tick) => {
          const y = yPos(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                className={tick === 0 ? 'jc-axis-baseline' : 'jc-axis-grid'}
              />
              <text x={padLeft - 10} y={y + 4} textAnchor="end" className="jc-axis-label">
                {tick === 0 ? '0' : compactSigned(tick)}
              </text>
            </g>
          );
        })}

        {/* Paired subtle Revenue & Cost bars behind the Profit spline */}
        {hasCosts &&
          series.map((m, idx) => {
            const cx = padLeft + slotW * idx + slotW / 2;
            const revVal = resolvedPoints[idx].totalRevenue;
            const costVal = m.supplierCost;
            const revTop = yPos(revVal);
            const revH = Math.max(0, zeroY - revTop);
            const costTop = yPos(costVal);
            const costH = Math.max(0, zeroY - costTop);
            const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;

            return (
              <g
                key={`bars-${m.month}`}
                className={isDimmed ? 'jc-combo-bars is-dimmed' : 'jc-combo-bars'}
                aria-hidden="true"
              >
                {revH > 0.5 && (
                  <rect
                    x={cx - pairBarW - pairGap / 2}
                    y={revTop}
                    width={pairBarW}
                    height={revH}
                    rx={3}
                    className="jc-combo-bar-rev"
                  />
                )}
                {costH > 0.5 && (
                  <rect
                    x={cx + pairGap / 2}
                    y={costTop}
                    width={pairBarW}
                    height={costH}
                    rx={3}
                    className="jc-combo-bar-cost"
                  />
                )}
              </g>
            );
          })}

        {revenueOnlyArea && <path d={revenueOnlyArea} fill={`url(#area-combo-${gradId})`} />}

        {curveSpline && (
          <path
            d={curveSpline}
            className={hasCosts ? 'jc-spline-profit-combo' : 'jc-spline-main-forest'}
            stroke={hasCosts ? `url(#stroke-combo-${gradId})` : undefined}
            fill="none"
          />
        )}

        {/* Interactive columns + Profit nodes */}
        {series.map((m, idx) => {
          const mNum = Number(m.month.slice(5, 7));
          const pt = curvePts[idx];
          const { value: val, hasValue } = resolvedPoints[idx];
          const isSelected = m.month === selectedId;
          const isHovered = hoveredIdx === idx;
          const isNeg = hasCosts && val < 0;
          const showLabel =
            hasValue && (isSelected || isHovered || (series.length <= 8 && val !== 0));

          return (
            <g
              key={m.month}
              className={isSelected ? 'jc-vbar-group is-selected' : 'jc-vbar-group'}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${fullMonthLabel(m.month)} : ${
                hasCosts
                  ? hasValue
                    ? `bénéfice net ${formatSignedFcfa(val)}`
                    : 'bénéfice non calculé'
                  : `revenu ${formatFcfa(val)}`
              }`}
              onClick={() => onSelectMonth(mNum)}
              onKeyDown={(e) => handleInteractiveKeyDown(e, () => onSelectMonth(mNum))}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
            >
              <rect
                x={padLeft + slotW * idx + 2}
                y={padTop - 10}
                width={Math.max(4, slotW - 4)}
                height={plotH + 14}
                rx={8}
                className={isSelected ? 'jc-spline-hit is-selected' : 'jc-spline-hit'}
              />

              {(isHovered || isSelected) && (
                <line
                  x1={pt.x}
                  y1={padTop}
                  x2={pt.x}
                  y2={padTop + plotH}
                  className={isSelected ? 'jc-crosshair-line is-selected' : 'jc-crosshair-line'}
                />
              )}

              {(isSelected || isHovered) && hasValue && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={9.5}
                  className={isNeg ? 'jc-node-halo is-danger' : 'jc-node-halo is-forest'}
                />
              )}

              {hasValue && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected || isHovered ? 5.4 : 3.8}
                  className={`jc-node-dot ${isNeg ? 'is-danger' : 'is-forest'}${
                    isSelected || isHovered ? ' is-active' : ''
                  }`}
                />
              )}

              {showLabel && (
                <text
                  x={pt.x}
                  y={isNeg ? Math.min(height - 22, pt.y + 22) : Math.max(16, pt.y - 14)}
                  textAnchor="middle"
                  className={`${
                    isSelected || isHovered ? 'jc-vbar-value is-selected' : 'jc-vbar-value'
                  }${isNeg ? ' is-neg' : ''}`}
                >
                  {hasCosts ? compactSigned(val) : compactAmount(val)}
                </text>
              )}

              <text
                x={pt.x}
                y={height - 10}
                textAnchor="middle"
                className={isSelected ? 'jc-xaxis-label is-selected' : 'jc-xaxis-label'}
              >
                {shortMonth(m.month)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export type ServiceDonutMetric = 'sales' | 'profit' | 'subscribers';

export interface ServiceDonutRow {
  service: string;
  activeCount: number;
  yearSalesXof: number;
  monthlyRevenueXof: number;
  monthlyProfitXof: number | null;
}

/**
 * 3. Interactive Service Distribution Donut Chart — switches between Sales, Net Profit, and Subscribers.
 * Hovering or focusing a slice updates the centered KPI; clicking filters the page by that service.
 */
export function ServiceDistributionDonut({
  rows,
  year,
  selectedService,
  onSelectService,
}: {
  rows: readonly ServiceDonutRow[];
  year: number;
  selectedService: string;
  onSelectService: (service: string) => void;
}) {
  const hasProfit = rows.some((r) => r.monthlyProfitXof !== null && r.monthlyProfitXof > 0);
  const [mode, setMode] = useState<ServiceDonutMetric>('sales');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const effectiveMode: ServiceDonutMetric =
    mode === 'profit' && !hasProfit ? 'sales' : mode;

  const inputs = rows.map((r) => {
    if (effectiveMode === 'profit') {
      return {
        id: r.service,
        label: r.service,
        value: r.monthlyProfitXof ?? 0,
        secondaryLabel: `${formatInt(r.activeCount)} ab.`,
      };
    }
    if (effectiveMode === 'subscribers') {
      return {
        id: r.service,
        label: r.service,
        value: r.activeCount,
        secondaryLabel: r.monthlyRevenueXof > 0 ? `${compactAmount(r.monthlyRevenueXof)}/m` : undefined,
      };
    }
    return {
      id: r.service,
      label: r.service,
      value: r.yearSalesXof > 0 ? r.yearSalesXof : r.monthlyRevenueXof,
      secondaryLabel: `${formatInt(r.activeCount)} ab.`,
    };
  });

  const breakdown = buildDonutBreakdown(inputs, 6);

  const size = 200;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 74;
  const strokeWidth = 24;
  const circumference = 2 * Math.PI * radius;
  const gapPx = breakdown.slices.length > 1 ? 3 : 0;

  const activeSlice =
    (hoveredId ? breakdown.slices.find((s) => s.id === hoveredId) : null) ??
    (selectedService !== 'all'
      ? breakdown.slices.find((s) => s.id.toLowerCase() === selectedService.toLowerCase())
      : null);

  const formatMetricValue = (val: number) => {
    if (effectiveMode === 'subscribers') return `${formatInt(val)} ab.`;
    return formatFcfa(val);
  };

  const formatCompactMetric = (val: number) => {
    if (effectiveMode === 'subscribers') return formatInt(val);
    if (Math.abs(val) >= 1_000_000) {
      return `${(val / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M F`;
    }
    return `${formatInt(val)} F`;
  };

  const centerTitle = activeSlice
    ? activeSlice.label
    : effectiveMode === 'profit'
      ? 'Bénéfice / mois'
      : effectiveMode === 'subscribers'
        ? 'Abonnés actifs'
        : `Ventes ${year}`;

  const centerValue = activeSlice
    ? formatCompactMetric(activeSlice.value)
    : formatCompactMetric(breakdown.total);

  const centerSub = activeSlice
    ? `${formatDecimal(activeSlice.percent, 1)} % du total`
    : `${formatInt(rows.length)} offre${rows.length > 1 ? 's' : ''}`;

  return (
    <div className="jc-donut-panel">
      <div className="jc-donut-head">
        <div>
          <h3>Répartition par service</h3>
          <p className="jc-donut-sub">
            Cliquez sur un service pour filtrer toute la page.
          </p>
        </div>
        <div
          className="jc-stats-metric-seg jc-donut-mode-seg"
          role="group"
          aria-label="Critère de répartition par service"
        >
          <button
            type="button"
            aria-pressed={effectiveMode === 'sales'}
            onClick={() => setMode('sales')}
          >
            Ventes
          </button>
          {hasProfit && (
            <button
              type="button"
              aria-pressed={effectiveMode === 'profit'}
              onClick={() => setMode('profit')}
            >
              Bénéfice
            </button>
          )}
          <button
            type="button"
            aria-pressed={effectiveMode === 'subscribers'}
            onClick={() => setMode('subscribers')}
          >
            Abonnés
          </button>
        </div>
      </div>

      {breakdown.slices.length === 0 ? (
        <p className="jc-stats-muted-note">
          Aucune donnée positive disponible pour cette répartition.
        </p>
      ) : (
        <div className="jc-donut-body" onMouseLeave={() => setHoveredId(null)}>
          <div className="jc-donut-ring-wrap">
            <svg
              className="jc-donut-svg"
              viewBox={`0 0 ${size} ${size}`}
              role="img"
              aria-label={`Répartition par service selon ${centerTitle}`}
            >
              <circle
                cx={cx}
                cy={cy}
                r={radius}
                fill="none"
                strokeWidth={strokeWidth}
                className="jc-donut-track"
              />
              {breakdown.slices.map((slice) => {
                const rawLen = slice.fraction * circumference;
                const segLen = Math.max(2, rawLen - gapPx);
                const offset = -slice.startFraction * circumference;
                const isSelected =
                  !slice.isOther &&
                  selectedService !== 'all' &&
                  slice.id.toLowerCase() === selectedService.toLowerCase();
                const isHighlighted = hoveredId === slice.id || isSelected;
                const isDimmed = hoveredId !== null && hoveredId !== slice.id;

                return (
                  <circle
                    key={slice.id}
                    cx={cx}
                    cy={cy}
                    r={radius}
                    fill="none"
                    strokeWidth={isHighlighted ? strokeWidth + 4 : strokeWidth}
                    strokeDasharray={`${segLen.toFixed(2)} ${circumference.toFixed(2)}`}
                    strokeDashoffset={offset.toFixed(2)}
                    transform={`rotate(-90 ${cx} ${cy})`}
                    className={`jc-donut-seg jc-donut-c${slice.colorIndex}${
                      isDimmed ? ' is-dimmed' : ''
                    }${isHighlighted ? ' is-active' : ''}`}
                    role={slice.isOther ? undefined : 'button'}
                    tabIndex={slice.isOther ? undefined : 0}
                    aria-label={`${slice.label} : ${formatMetricValue(slice.value)} (${formatDecimal(slice.percent, 1)} %)`}
                    onMouseEnter={() => setHoveredId(slice.id)}
                    onFocus={() => setHoveredId(slice.id)}
                    onBlur={() => setHoveredId((prev) => (prev === slice.id ? null : prev))}
                    onClick={() => {
                      if (!slice.isOther) {
                        onSelectService(isSelected ? 'all' : slice.id);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (!slice.isOther) {
                        handleInteractiveKeyDown(e, () =>
                          onSelectService(isSelected ? 'all' : slice.id)
                        );
                      }
                    }}
                  />
                );
              })}
            </svg>
            <div className="jc-donut-center" aria-live="polite">
              <span className="jc-donut-center-label">{centerTitle}</span>
              <strong className="jc-donut-center-val">{centerValue}</strong>
              <small className="jc-donut-center-sub">{centerSub}</small>
            </div>
          </div>

          <ul className="jc-donut-legend">
            {breakdown.slices.map((slice) => {
              const isSelected =
                !slice.isOther &&
                selectedService !== 'all' &&
                slice.id.toLowerCase() === selectedService.toLowerCase();
              const isHovered = hoveredId === slice.id;

              return (
                <li key={slice.id}>
                  <button
                    type="button"
                    disabled={slice.isOther}
                    className={`jc-donut-legend-row${isSelected ? ' is-selected' : ''}${
                      isHovered ? ' is-hovered' : ''
                    }`}
                    aria-pressed={slice.isOther ? undefined : isSelected}
                    onMouseEnter={() => setHoveredId(slice.id)}
                    onFocus={() => setHoveredId(slice.id)}
                    onBlur={() => setHoveredId((prev) => (prev === slice.id ? null : prev))}
                    onClick={() => {
                      if (!slice.isOther) {
                        onSelectService(isSelected ? 'all' : slice.id);
                      }
                    }}
                  >
                    <span className="jc-donut-legend-left">
                      <i
                        className={`jc-donut-swatch jc-donut-c${slice.colorIndex}`}
                        aria-hidden="true"
                      />
                      <span className="jc-donut-legend-name">{slice.label}</span>
                    </span>
                    <span className="jc-donut-legend-right">
                      <strong>{formatCompactMetric(slice.value)}</strong>
                      <small>{formatDecimal(slice.percent, 0)} %</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {effectiveMode === 'profit' && breakdown.negativeCount > 0 && (
        <p className="jc-donut-note">
          {formatInt(breakdown.negativeCount)} offre
          {breakdown.negativeCount > 1 ? 's' : ''} déficitaire
          {breakdown.negativeCount > 1 ? 's' : ''} hors anneau positif (visible
          {breakdown.negativeCount > 1 ? 's' : ''} dans le tableau).
        </p>
      )}
    </div>
  );
}

export function MiniSparkArea({
  months,
  selectedId,
}: {
  months: readonly CustomerStatsMonth[];
  selectedId: string;
}) {
  if (months.length < 2) return null;
  const w = 176;
  const h = 44;
  const padX = 8;
  const padY = 6;
  const maxVal = Math.max(1, ...months.map((m) => m.customers));
  const step = (w - padX * 2) / (months.length - 1);

  const pts = months.map((m, idx) => ({
    x: padX + idx * step,
    y: padY + (1 - m.customers / maxVal) * (h - padY * 2),
    m,
  }));

  const spline = buildSmoothSplinePath(pts);
  const area = buildSmoothAreaPath(pts, h - padY);

  return (
    <svg
      className="jc-compact-spark"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="Courbe des 6 derniers mois"
    >
      <path d={area} className="jc-trend-area-main" />
      <path d={spline} className="jc-compact-spark-line" fill="none" />
      {pts.map((p) => (
        <circle
          key={p.m.month}
          cx={p.x}
          cy={p.y}
          r={p.m.month === selectedId ? 4 : 2.2}
          className={p.m.month === selectedId ? 'jc-spark-dot is-current' : 'jc-spark-dot'}
        />
      ))}
    </svg>
  );
}
