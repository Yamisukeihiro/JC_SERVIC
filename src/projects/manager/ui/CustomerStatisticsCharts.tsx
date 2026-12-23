import {
  computeDonutBreakdown,
  computeMonthlyRatesSeries,
  computeNiceAxisTicks,
  type CustomerMetricKey,
  type CustomerStatsMonth,
} from '../domain/customerStatistics';

const formatInt = (n: number) => Math.round(n).toLocaleString('fr-FR');
const formatDecimal = (n: number, digits = 1) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: digits });

const shortMonth = (id: string) =>
  new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' })
    .format(new Date(id + '-01T00:00:00Z'))
    .replace(/\.$/, '');

export function RetentionDonut({
  month,
  annualAvgRenewal,
}: {
  month: CustomerStatsMonth;
  annualAvgRenewal: number | null;
}) {
  const radius = 44;
  const donut = computeDonutBreakdown(month, radius);
  const renewedDash = `${donut.renewedLength.toFixed(2)} ${donut.circumference.toFixed(2)}`;
  const newDash = `${donut.newLength.toFixed(2)} ${donut.circumference.toFixed(2)}`;
  const newOffset = (-donut.renewedLength).toFixed(2);

  return (
    <div className="jc-donut-block">
      <div className="jc-donut-figure">
        <svg
          className="jc-donut-svg"
          viewBox="0 0 120 120"
          role="img"
          aria-label={`Répartition du mois : ${formatDecimal(donut.renewalPercent)} % de renouvellements et ${formatDecimal(donut.newPercent)} % de nouveaux clients`}
        >
          <circle cx="60" cy="60" r={radius} className="jc-donut-track" />
          {donut.renewedLength > 0 && (
            <circle
              cx="60"
              cy="60"
              r={radius}
              className="jc-donut-arc-renewed"
              strokeDasharray={renewedDash}
              strokeDashoffset="0"
              transform="rotate(-90 60 60)"
            />
          )}
          {donut.newLength > 0 && (
            <circle
              cx="60"
              cy="60"
              r={radius}
              className="jc-donut-arc-new"
              strokeDasharray={newDash}
              strokeDashoffset={newOffset}
              transform="rotate(-90 60 60)"
            />
          )}
        </svg>
        <div className="jc-donut-center">
          <strong>
            {donut.total > 0 ? `${formatDecimal(donut.renewalPercent, 0)} %` : '—'}
          </strong>
          <span>Renouvellement</span>
        </div>
      </div>

      <dl className="jc-donut-legend">
        <div>
          <dt>
            <i className="jc-swatch is-forest" aria-hidden="true" />
            Renouvellements
          </dt>
          <dd>
            <strong>{formatInt(month.renewed)}</strong>
            <span>{donut.total > 0 ? `${formatDecimal(donut.renewalPercent)} %` : '—'}</span>
          </dd>
        </div>
        <div>
          <dt>
            <i className="jc-swatch is-amber" aria-hidden="true" />
            Nouveaux clients
          </dt>
          <dd>
            <strong>{formatInt(month.new_customers)}</strong>
            <span>{donut.total > 0 ? `${formatDecimal(donut.newPercent)} %` : '—'}</span>
          </dd>
        </div>
        {annualAvgRenewal !== null && (
          <div className="jc-donut-benchmark">
            <dt>Moyenne annuelle</dt>
            <dd>
              <strong>{formatDecimal(annualAvgRenewal)} %</strong>
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

export function VerticalColumnChart({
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

  return (
    <div className="jc-svg-chart-shell">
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
              onClick={() => onSelectMonth(mNum)}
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
    </div>
  );
}

export function TrendAreaChart({
  months,
  prevByMonthNum,
  selectedId,
  showCovered,
  comparePrevYear,
  year,
  onSelectMonth,
}: {
  months: readonly CustomerStatsMonth[];
  prevByMonthNum: ReadonlyMap<number, CustomerStatsMonth>;
  selectedId: string;
  showCovered: boolean;
  comparePrevYear: boolean;
  year: number;
  onSelectMonth: (monthNum: number) => void;
}) {
  const width = 760;
  const height = 264;
  const padLeft = 44;
  const padRight = 22;
  const padTop = 24;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const rawMax = months.reduce((acc, m) => {
    const mNum = Number(m.month.slice(5, 7));
    const prevVal =
      comparePrevYear && prevByMonthNum.has(mNum) ? prevByMonthNum.get(mNum)!.customers : 0;
    const covVal = showCovered ? m.covered : 0;
    return Math.max(acc, m.customers, m.new_customers, m.renewed, covVal, prevVal);
  }, 0);

  const ticks = computeNiceAxisTicks(rawMax, 4);
  const axisMax = Math.max(1, ticks[ticks.length - 1]);
  const xStep = months.length > 1 ? plotW / (months.length - 1) : 0;
  const xPos = (idx: number) => (months.length > 1 ? padLeft + idx * xStep : padLeft + plotW / 2);
  const yPos = (value: number) => padTop + plotH - (value / axisMax) * plotH;

  const customerPts = months.map((m, idx) => ({
    x: xPos(idx),
    y: yPos(m.customers),
    m,
    idx,
  }));
  const renewedPts = months.map((m, idx) => ({ x: xPos(idx), y: yPos(m.renewed) }));
  const newPts = months.map((m, idx) => ({ x: xPos(idx), y: yPos(m.new_customers) }));
  const coveredPts = showCovered
    ? months.map((m, idx) => ({ x: xPos(idx), y: yPos(m.covered) }))
    : [];
  const prevPts =
    comparePrevYear && prevByMonthNum.size > 0
      ? months
          .map((m, idx) => {
            const prev = prevByMonthNum.get(Number(m.month.slice(5, 7)));
            return prev ? { x: xPos(idx), y: yPos(prev.customers), key: m.month } : null;
          })
          .filter((p): p is NonNullable<typeof p> => p !== null)
      : [];

  const toLine = (pts: ReadonlyArray<{ x: number; y: number }>) =>
    pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const areaPath =
    customerPts.length > 1
      ? `M ${customerPts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
        customerPts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
        ` L ${customerPts[customerPts.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const selectedPt = customerPts.find((p) => p.m.month === selectedId) ?? null;

  return (
    <svg
      className="jc-vchart-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Courbes d’évolution mensuelle ${year}`}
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

      {selectedPt && (
        <line
          x1={selectedPt.x}
          y1={padTop - 4}
          x2={selectedPt.x}
          y2={padTop + plotH}
          className="jc-trend-crosshair"
        />
      )}

      {areaPath && <path d={areaPath} className="jc-trend-area-main" />}

      {coveredPts.length > 1 && (
        <polyline points={toLine(coveredPts)} className="jc-trend-line-covered" fill="none" />
      )}
      {prevPts.length > 1 && (
        <polyline points={toLine(prevPts)} className="jc-yoy-line" fill="none" />
      )}
      {renewedPts.length > 1 && (
        <polyline points={toLine(renewedPts)} className="jc-trend-line-renewed" fill="none" />
      )}
      {newPts.length > 1 && (
        <polyline points={toLine(newPts)} className="jc-trend-line-new" fill="none" />
      )}
      {customerPts.length > 1 && (
        <polyline points={toLine(customerPts)} className="jc-trend-line-main" fill="none" />
      )}

      {customerPts.map(({ x, y, m }) => {
        const mNum = Number(m.month.slice(5, 7));
        const isSelected = m.month === selectedId;
        return (
          <g
            key={m.month}
            className="jc-trend-hit"
            onClick={() => onSelectMonth(mNum)}
          >
            <rect
              x={x - Math.max(16, xStep / 2)}
              y={padTop}
              width={Math.max(32, xStep || 44)}
              height={plotH + padBottom}
              className="jc-hit-transparent"
            />
            <circle
              cx={x}
              cy={y}
              r={isSelected ? 6 : 3.5}
              className={isSelected ? 'jc-trend-node is-selected' : 'jc-trend-node'}
            />
            {isSelected && (
              <text x={x} y={Math.max(14, y - 11)} textAnchor="middle" className="jc-vbar-value is-selected">
                {formatInt(m.customers)}
              </text>
            )}
            <text
              x={x}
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
  );
}

export function RetentionRateChart({
  months,
  selectedId,
  onSelectMonth,
}: {
  months: readonly CustomerStatsMonth[];
  selectedId: string;
  onSelectMonth: (monthNum: number) => void;
}) {
  const series = computeMonthlyRatesSeries(months);
  const width = 760;
  const height = 198;
  const padLeft = 44;
  const padRight = 22;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const ticks = [0, 25, 50, 75, 100];

  const xStep = series.length > 1 ? plotW / (series.length - 1) : 0;
  const xPos = (idx: number) => (series.length > 1 ? padLeft + idx * xStep : padLeft + plotW / 2);
  const yPos = (pct: number) => padTop + plotH - (Math.min(100, Math.max(0, pct)) / 100) * plotH;

  const renewalPts = series
    .map((p, idx) => (p.renewalRate !== null ? { x: xPos(idx), y: yPos(p.renewalRate), p } : null))
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const newPts = series
    .map((p, idx) => (p.newShareRate !== null ? { x: xPos(idx), y: yPos(p.newShareRate), p } : null))
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const toLine = (pts: ReadonlyArray<{ x: number; y: number }>) =>
    pts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ');

  return (
    <svg
      className="jc-vchart-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Évolution mensuelle du taux de renouvellement et de la part de nouveaux clients"
    >
      {ticks.map((t) => {
        const y = yPos(t);
        return (
          <g key={t}>
            <line
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              className={t === 0 ? 'jc-axis-baseline' : 'jc-axis-grid'}
            />
            <text x={padLeft - 8} y={y + 4} textAnchor="end" className="jc-axis-label">
              {t} %
            </text>
          </g>
        );
      })}

      {renewalPts.length > 1 && (
        <polyline points={toLine(renewalPts)} className="jc-trend-line-main" fill="none" />
      )}
      {newPts.length > 1 && (
        <polyline points={toLine(newPts)} className="jc-trend-line-new" fill="none" />
      )}

      {series.map((item, idx) => {
        const x = xPos(idx);
        const mNum = Number(item.month.slice(5, 7));
        const isSelected = item.month === selectedId;
        return (
          <g key={item.month} className="jc-trend-hit" onClick={() => onSelectMonth(mNum)}>
            <rect
              x={x - Math.max(16, xStep / 2)}
              y={padTop}
              width={Math.max(32, xStep || 44)}
              height={plotH + padBottom}
              className="jc-hit-transparent"
            />
            {item.renewalRate !== null && (
              <circle
                cx={x}
                cy={yPos(item.renewalRate)}
                r={isSelected ? 5 : 3}
                className={isSelected ? 'jc-trend-node is-selected' : 'jc-trend-node'}
              />
            )}
            {item.newShareRate !== null && (
              <circle
                cx={x}
                cy={yPos(item.newShareRate)}
                r={isSelected ? 4.5 : 2.5}
                className="jc-trend-node-amber"
              />
            )}
            <text
              x={x}
              y={height - 10}
              textAnchor="middle"
              className={isSelected ? 'jc-xaxis-label is-selected' : 'jc-xaxis-label'}
            >
              {shortMonth(item.month)}
            </text>
          </g>
        );
      })}
    </svg>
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
}: {
  series: readonly {
    month: string;
    startedValue: number;
    coveredValue: number;
  }[];
  field: 'startedValue' | 'coveredValue';
  selectedId: string;
  year: number;
  onSelectMonth: (monthNum: number) => void;
}) {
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

  return (
    <div className="jc-svg-chart-shell">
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
              onClick={() => onSelectMonth(mNum)}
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

      <div className="jc-month-pill-strip" role="group" aria-label="Sélection directe du mois (FCFA)">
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
    </div>
  );
}

export function RevenueTrendChart({
  series,
  selectedId,
  year,
  onSelectMonth,
}: {
  series: readonly {
    month: string;
    startedValue: number;
    coveredValue: number;
  }[];
  selectedId: string;
  year: number;
  onSelectMonth: (monthNum: number) => void;
}) {
  const width = 760;
  const height = 220;
  const padLeft = 58;
  const padRight = 22;
  const padTop = 22;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const rawMax = series.reduce(
    (acc, m) => Math.max(acc, m.startedValue, m.coveredValue),
    0
  );
  const ticks = computeNiceAxisTicks(rawMax, 4);
  const axisMax = Math.max(1, ticks[ticks.length - 1]);
  const xStep = series.length > 1 ? plotW / (series.length - 1) : 0;
  const xPos = (idx: number) => (series.length > 1 ? padLeft + idx * xStep : padLeft + plotW / 2);
  const yPos = (value: number) => padTop + plotH - (Math.max(0, value) / axisMax) * plotH;

  const compactAmount = (val: number) => {
    if (val >= 1_000_000) return `${(val / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
    if (val >= 10_000) return `${Math.round(val / 1_000).toLocaleString('fr-FR')} k`;
    return formatInt(val);
  };

  const covPts = series.map((m, idx) => ({ x: xPos(idx), y: yPos(m.coveredValue), m }));
  const startPts = series.map((m, idx) => ({ x: xPos(idx), y: yPos(m.startedValue), m }));

  const toLine = (pts: ReadonlyArray<{ x: number; y: number }>) =>
    pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const areaPath =
    covPts.length > 1
      ? `M ${covPts[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
        covPts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
        ` L ${covPts[covPts.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const selectedPt = covPts.find((p) => p.m.month === selectedId) ?? null;

  return (
    <svg
      className="jc-vchart-svg"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Trajectoires tarifaires mensuelles ${year} en FCFA`}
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

      {selectedPt && (
        <line
          x1={selectedPt.x}
          y1={padTop - 4}
          x2={selectedPt.x}
          y2={padTop + plotH}
          className="jc-trend-crosshair"
        />
      )}

      {areaPath && <path d={areaPath} className="jc-trend-area-main" />}
      {covPts.length > 1 && (
        <polyline points={toLine(covPts)} className="jc-trend-line-main" fill="none" />
      )}
      {startPts.length > 1 && (
        <polyline points={toLine(startPts)} className="jc-trend-line-new" fill="none" />
      )}

      {series.map((m, idx) => {
        const x = xPos(idx);
        const mNum = Number(m.month.slice(5, 7));
        const isSelected = m.month === selectedId;
        const primaryVal = m.coveredValue > 0 ? m.coveredValue : m.startedValue;
        const primaryY = yPos(primaryVal);
        return (
          <g key={m.month} className="jc-trend-hit" onClick={() => onSelectMonth(mNum)}>
            <rect
              x={x - Math.max(16, xStep / 2)}
              y={padTop}
              width={Math.max(32, xStep || 44)}
              height={plotH + padBottom}
              className="jc-hit-transparent"
            />
            <circle
              cx={x}
              cy={primaryY}
              r={isSelected ? 5.5 : 3.2}
              className={isSelected ? 'jc-trend-node is-selected' : 'jc-trend-node'}
            />
            {isSelected && primaryVal > 0 && (
              <text
                x={x}
                y={Math.max(14, primaryY - 10)}
                textAnchor="middle"
                className="jc-vbar-value is-selected"
              >
                {compactAmount(primaryVal)} F
              </text>
            )}
            <text
              x={x}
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
  );
}

export function TopServicesValuation({
  services,
}: {
  services: readonly {
    service: string;
    count: number;
    totalValue: number;
    avgPrice: number;
    sharePercent: number;
  }[];
}) {
  if (services.length === 0) {
    return (
      <p className="jc-stats-muted-note">
        Aucun abonnement actif avec tarif catalogue enregistré pour le moment.
      </p>
    );
  }
  const maxVal = Math.max(1, ...services.map((s) => s.totalValue));

  return (
    <ul className="jc-quarter-bars">
      {services.map((item) => {
        const barW = Math.max(4, Math.round((item.totalValue / maxVal) * 100));
        return (
          <li key={item.service} className="jc-quarter-bar-item">
            <div className="jc-quarter-bar-top">
              <strong>
                {item.service} <span>· {item.count} actif{item.count > 1 ? 's' : ''}</span>
              </strong>
              <span className="jc-quarter-bar-meta">
                {formatInt(item.totalValue)} FCFA ({formatDecimal(item.sharePercent, 0)} %)
              </span>
            </div>
            <svg
              className="jc-quarter-svg"
              viewBox="0 0 100 8"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <rect x="0" y="0" width="100" height="8" rx="2" className="jc-bar-bg" />
              <rect x="0" y="0" width={barW} height="8" rx="2" className="jc-bar-fill-amber" />
            </svg>
            <div className="jc-quarter-bar-sub">
              <span>Prix moyen : {formatInt(item.avgPrice)} FCFA</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
