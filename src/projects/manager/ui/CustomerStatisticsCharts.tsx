import { useState, type KeyboardEvent } from 'react';
import {
  computeNiceAxisTicks,
  type CustomerMetricKey,
  type CustomerStatsMonth,
} from '../domain/customerStatistics';
import { resolveNetMarginChartValue } from '../domain/statisticsPricing';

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

function handleBarKeyDown(e: KeyboardEvent<SVGGElement>, onSelect: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    onSelect();
  }
}

export function VerticalColumnChart({
  months,
  prevByMonthNum,
  metric,
  selectedId,
  comparePrevYear,
  year,
  onSelectMonth,
  showMonthStrip = true,
}: {
  months: readonly CustomerStatsMonth[];
  prevByMonthNum: ReadonlyMap<number, CustomerStatsMonth>;
  metric: CustomerMetricKey;
  selectedId: string;
  comparePrevYear: boolean;
  year: number;
  onSelectMonth: (monthNum: number) => void;
  showMonthStrip?: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 760;
  const height = 276;
  const padLeft = 44;
  const padRight = 18;
  const padTop = 26;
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
  const barW = Math.min(34, Math.max(12, slotW * 0.54));

  const yPos = (value: number) => padTop + plotH - (value / axisMax) * plotH;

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
              val: prev[metric],
              month: m.month,
            };
          })
          .filter((p): p is NonNullable<typeof p> => p !== null)
      : [];

  const prevPolyline = prevPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const activeItem =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < months.length
      ? months[hoveredIdx]
      : null;

  return (
    <div
      className="jc-svg-chart-shell"
      onMouseLeave={() => setHoveredIdx(null)}
    >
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
        aria-label={`Graphique vertical mensuel ${year}`}
      >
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

        {months.map((m, idx) => {
          const mNum = Number(m.month.slice(5, 7));
          const cx = padLeft + slotW * idx + slotW / 2;
          const x = cx - barW / 2;
          const val = m[metric];
          const totalH = (val / axisMax) * plotH;
          const isSelected = m.month === selectedId;

          const newCount = metric === 'customers' ? Math.min(m.new_customers, val) : 0;
          const baseCount = Math.max(0, val - newCount);
          const baseH = (baseCount / axisMax) * plotH;
          const newH = (newCount / axisMax) * plotH;
          const topY = yPos(val);

          return (
            <g
              key={m.month}
              className={isSelected ? 'jc-vbar-group is-selected' : 'jc-vbar-group'}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${fullMonthLabel(m.month)} : ${formatInt(val)} clients (${formatInt(m.renewed)} renouvellements, ${formatInt(m.new_customers)} nouveaux)`}
              onClick={() => onSelectMonth(mNum)}
              onKeyDown={(e) => handleBarKeyDown(e, () => onSelectMonth(mNum))}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
            >
              <rect
                x={padLeft + slotW * idx + 3}
                y={padTop - 8}
                width={Math.max(4, slotW - 6)}
                height={plotH + 10}
                rx={6}
                className={isSelected ? 'jc-vbar-slot is-selected' : 'jc-vbar-slot'}
              />

              {metric === 'customers' ? (
                <>
                  {baseH > 0 && (
                    <rect
                      x={x}
                      y={padTop + plotH - baseH}
                      width={barW}
                      height={baseH}
                      rx={newH > 0 ? 0 : 4}
                      className="jc-bar-fill-main"
                    />
                  )}
                  {newH > 0 && (
                    <rect
                      x={x}
                      y={padTop + plotH - baseH - newH}
                      width={barW}
                      height={newH}
                      rx={4}
                      className="jc-bar-fill-amber"
                    />
                  )}
                </>
              ) : (
                totalH > 0 && (
                  <rect
                    x={x}
                    y={topY}
                    width={barW}
                    height={totalH}
                    rx={4}
                    className="jc-bar-fill-main"
                  />
                )
              )}

              {(isSelected || val > 0) && (
                <text
                  x={cx}
                  y={Math.max(14, topY - 7)}
                  textAnchor="middle"
                  className={isSelected ? 'jc-vbar-value is-selected' : 'jc-vbar-value'}
                >
                  {formatInt(val)}
                </text>
              )}

              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                className={isSelected ? 'jc-xaxis-label is-selected' : 'jc-xaxis-label'}
              >
                {shortMonth(m.month)}
              </text>
            </g>
          );
        })}

        {prevPoints.length > 1 && (
          <polyline points={prevPolyline} className="jc-yoy-line" fill="none" />
        )}
        {prevPoints.map((p) => (
          <circle key={p.month} cx={p.x} cy={p.y} r={3.5} className="jc-yoy-dot" />
        ))}
      </svg>

      {showMonthStrip && (
        <div className="jc-month-pill-strip" role="group" aria-label="Sélection directe du mois">
          {months.map((m) => {
            const mNum = Number(m.month.slice(5, 7));
            const isSelected = m.month === selectedId;
            return (
              <button
                key={m.month}
                type="button"
                className="jc-month-chip"
                aria-pressed={isSelected}
                onClick={() => onSelectMonth(mNum)}
              >
                <span>{shortMonth(m.month)}</span>
                <strong>{formatInt(m[metric])}</strong>
              </button>
            );
          })}
        </div>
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

  const line = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area =
    `M ${pts[0].x.toFixed(1)} ${(h - padY).toFixed(1)} ` +
    pts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
    ` L ${pts[pts.length - 1].x.toFixed(1)} ${(h - padY).toFixed(1)} Z`;

  return (
    <svg
      className="jc-compact-spark"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="Courbe des 6 derniers mois"
    >
      <path d={area} className="jc-trend-area-main" />
      <polyline points={line} className="jc-compact-spark-line" fill="none" />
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

export function RevenueColumnChart({
  series,
  field,
  selectedId,
  year,
  onSelectMonth,
  showMonthStrip = true,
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
  showMonthStrip?: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 760;
  const height = 264;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 26;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const rawMax = series.reduce((acc, m) => Math.max(acc, m[field]), 0);
  const ticks = computeNiceAxisTicks(rawMax, 4);
  const axisMax = Math.max(1, ticks[ticks.length - 1]);
  const slotW = plotW / Math.max(1, series.length);
  const barW = Math.min(34, Math.max(12, slotW * 0.54));

  const yPos = (value: number) => padTop + plotH - (Math.max(0, value) / axisMax) * plotH;
  const compactAmount = (val: number) => {
    if (val >= 1_000_000) return `${(val / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
    if (val >= 10_000) return `${Math.round(val / 1_000).toLocaleString('fr-FR')} k`;
    return formatInt(val);
  };

  const activeItem =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < series.length
      ? series[hoveredIdx]
      : null;

  return (
    <div
      className="jc-svg-chart-shell"
      onMouseLeave={() => setHoveredIdx(null)}
    >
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
        aria-label={`Graphique tarifaire mensuel ${year} en FCFA`}
      >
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

        {series.map((m, idx) => {
          const mNum = Number(m.month.slice(5, 7));
          const cx = padLeft + slotW * idx + slotW / 2;
          const x = cx - barW / 2;
          const val = m[field];
          const barH = (Math.max(0, val) / axisMax) * plotH;
          const topY = yPos(val);
          const isSelected = m.month === selectedId;

          return (
            <g
              key={m.month}
              className={isSelected ? 'jc-vbar-group is-selected' : 'jc-vbar-group'}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${fullMonthLabel(m.month)} : ${formatFcfa(val)}`}
              onClick={() => onSelectMonth(mNum)}
              onKeyDown={(e) => handleBarKeyDown(e, () => onSelectMonth(mNum))}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
            >
              <rect
                x={padLeft + slotW * idx + 3}
                y={padTop - 8}
                width={Math.max(4, slotW - 6)}
                height={plotH + 10}
                rx={6}
                className={isSelected ? 'jc-vbar-slot is-selected' : 'jc-vbar-slot'}
              />

              {barH > 0 && (
                <rect
                  x={x}
                  y={topY}
                  width={barW}
                  height={barH}
                  rx={4}
                  className={field === 'coveredValue' ? 'jc-bar-fill-main' : 'jc-bar-fill-amber'}
                />
              )}

              {(isSelected || val > 0) && (
                <text
                  x={cx}
                  y={Math.max(14, topY - 7)}
                  textAnchor="middle"
                  className={isSelected ? 'jc-vbar-value is-selected' : 'jc-vbar-value'}
                >
                  {compactAmount(val)}
                </text>
              )}

              <text
                x={cx}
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

      {showMonthStrip && (
        <div
          className="jc-month-pill-strip"
          role="group"
          aria-label="Sélection directe du mois (FCFA)"
        >
          {series.map((m) => {
            const mNum = Number(m.month.slice(5, 7));
            const isSelected = m.month === selectedId;
            return (
              <button
                key={m.month}
                type="button"
                className="jc-month-chip"
                aria-pressed={isSelected}
                onClick={() => onSelectMonth(mNum)}
              >
                <span>{shortMonth(m.month)}</span>
                <strong>{compactAmount(m[field])}</strong>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function NetMarginColumnChart({
  series,
  selectedId,
  year,
  onSelectMonth,
  showMonthStrip = true,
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
  showMonthStrip?: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 760;
  const height = 288;
  const padLeft = 62;
  const padRight = 18;
  const padTop = 28;
  const padBottom = 44;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const hasCosts = series.some((m) => m.hasSupplierCost && m.netMargin !== null);
  const resolvedPoints = series.map((m) => resolveNetMarginChartValue(m, hasCosts));
  const values = resolvedPoints.map((p) => p.value);
  const rawMax = Math.max(0, ...values);
  const rawMin = Math.min(0, ...values);

  const posTicks = rawMax > 0 ? computeNiceAxisTicks(rawMax, rawMin < 0 ? 2 : 4) : [0];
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
  const barW = Math.min(34, Math.max(12, slotW * 0.54));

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

  const activeItem =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < series.length
      ? series[hoveredIdx]
      : null;
  const activeResolved =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < resolvedPoints.length
      ? resolvedPoints[hoveredIdx]
      : null;

  return (
    <div
      className="jc-svg-chart-shell"
      onMouseLeave={() => setHoveredIdx(null)}
    >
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
            {hasCosts && activeItem.marginPercent !== null && activeItem.marginPercent !== undefined && (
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
            ? `Graphique de marge nette mensuelle ${year} en FCFA`
            : `Graphique du revenu mensuel ${year} en FCFA`
        }
      >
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

        {series.map((m, idx) => {
          const mNum = Number(m.month.slice(5, 7));
          const cx = padLeft + slotW * idx + slotW / 2;
          const x = cx - barW / 2;
          const { value: val, hasValue } = resolvedPoints[idx];
          const valY = yPos(val);
          const barTop = Math.min(zeroY, valY);
          const barH = hasValue ? Math.abs(valY - zeroY) : 0;
          const isSelected = m.month === selectedId;
          const isNeg = val < 0;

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
              onKeyDown={(e) => handleBarKeyDown(e, () => onSelectMonth(mNum))}
              onMouseEnter={() => setHoveredIdx(idx)}
              onFocus={() => setHoveredIdx(idx)}
              onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
            >
              <rect
                x={padLeft + slotW * idx + 3}
                y={padTop - 8}
                width={Math.max(4, slotW - 6)}
                height={plotH + 10}
                rx={6}
                className={isSelected ? 'jc-vbar-slot is-selected' : 'jc-vbar-slot'}
              />

              {barH > 0.5 && (
                <rect
                  x={x}
                  y={barTop}
                  width={barW}
                  height={barH}
                  rx={4}
                  className={isNeg ? 'jc-bar-fill-danger' : 'jc-bar-fill-main'}
                />
              )}

              {hasValue && (isSelected || val !== 0) && (
                <text
                  x={cx}
                  y={isNeg ? Math.min(height - 26, barTop + barH + 13) : Math.max(14, barTop - 6)}
                  textAnchor="middle"
                  className={`${isSelected ? 'jc-vbar-value is-selected' : 'jc-vbar-value'}${
                    isNeg ? ' is-neg' : ''
                  }`}
                >
                  {compactSigned(val)}
                </text>
              )}

              <text
                x={cx}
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

      {showMonthStrip && (
        <div
          className="jc-month-pill-strip"
          role="group"
          aria-label="Sélection directe du mois (marge nette)"
        >
          {series.map((m, idx) => {
            const mNum = Number(m.month.slice(5, 7));
            const isSelected = m.month === selectedId;
            const { value, hasValue } = resolvedPoints[idx];
            return (
              <button
                key={m.month}
                type="button"
                className="jc-month-chip"
                aria-pressed={isSelected}
                onClick={() => onSelectMonth(mNum)}
              >
                <span>{shortMonth(m.month)}</span>
                <strong
                  className={
                    !hasValue ? undefined : value < 0 ? 'is-danger' : value > 0 ? 'is-ok' : undefined
                  }
                >
                  {!hasValue ? '—' : compactSigned(value)}
                </strong>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
