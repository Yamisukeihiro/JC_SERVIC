export interface ChartPoint {
  x: number;
  y: number;
}

/**
 * Generates an SVG cubic Bézier path through `points` using the Fritsch-Carlson
 * monotone cubic Hermite interpolation algorithm.
 * Unlike Catmull-Rom splines, monotone cubic curves stay smooth while NEVER
 * overshooting local minima/maxima (e.g. dipping below the zero baseline).
 */
export function buildSmoothSplinePath(points: readonly ChartPoint[]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  }
  if (n === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  const dx: number[] = new Array(n - 1);
  const dy: number[] = new Array(n - 1);
  const slopes: number[] = new Array(n - 1);

  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1].x - points[i].x;
    dy[i] = points[i + 1].y - points[i].y;
    slopes[i] = dx[i] !== 0 ? dy[i] / dx[i] : 0;
  }

  const tangents: number[] = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    const prev = slopes[i - 1];
    const next = slopes[i];
    if (prev === 0 || next === 0 || Math.sign(prev) !== Math.sign(next)) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / prev + w2 / next);
    }
  }

  // Clamp endpoint tangents to prevent overshoot at boundaries
  if (Math.sign(tangents[0]) !== Math.sign(slopes[0])) {
    tangents[0] = 0;
  } else if (Math.abs(tangents[0]) > 3 * Math.abs(slopes[0])) {
    tangents[0] = 3 * slopes[0];
  }
  if (Math.sign(tangents[n - 1]) !== Math.sign(slopes[n - 2])) {
    tangents[n - 1] = 0;
  } else if (Math.abs(tangents[n - 1]) > 3 * Math.abs(slopes[n - 2])) {
    tangents[n - 1] = 3 * slopes[n - 2];
  }

  const segments: string[] = [`M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`];
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    const c1x = points[i].x + h / 3;
    const c1y = points[i].y + (tangents[i] * h) / 3;
    const c2x = points[i + 1].x - h / 3;
    const c2y = points[i + 1].y - (tangents[i + 1] * h) / 3;
    segments.push(
      `C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${points[i + 1].x.toFixed(1)} ${points[i + 1].y.toFixed(1)}`
    );
  }
  return segments.join(' ');
}

/**
 * Closes a monotone cubic spline smoothly down to `baselineY` to form an area fill path.
 */
export function buildSmoothAreaPath(
  points: readonly ChartPoint[],
  baselineY: number
): string {
  if (points.length < 2) return '';
  const spline = buildSmoothSplinePath(points);
  const first = points[0];
  const last = points[points.length - 1];
  return `${spline} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
}

/**
 * Computes the average over non-null finite values.
 * When `onlyPositive` is true (default), ignores trailing empty months (0) so
 * early-year averages reflect actual active months rather than future empty slots.
 */
export function computeSeriesAverage(
  values: readonly (number | null | undefined)[],
  onlyPositive = true
): number | null {
  const filtered = values.filter(
    (v): v is number =>
      typeof v === 'number' && Number.isFinite(v) && (!onlyPositive || v > 0)
  );
  if (filtered.length === 0) return null;
  const sum = filtered.reduce((acc, v) => acc + v, 0);
  return sum / filtered.length;
}

export interface DonutSliceInput {
  id: string;
  label: string;
  value: number;
  secondaryLabel?: string;
}

export interface DonutSlice {
  id: string;
  label: string;
  value: number;
  percent: number;
  colorIndex: number;
  isOther: boolean;
  secondaryLabel?: string;
  /** Offset ratio [0..1) along the circumference */
  startFraction: number;
  /** Fraction (0..1] of the full circle */
  fraction: number;
}

export interface DonutBreakdownResult {
  total: number;
  slices: DonutSlice[];
  negativeCount: number;
}

/**
 * Computes sorted donut chart slices with automatic grouping of tail entries into "Autres".
 * Only strictly positive values contribute to ring segments; negative entries are counted
 * in `negativeCount` so the UI can note deficit services cleanly without distorting geometry.
 */
export function buildDonutBreakdown(
  items: readonly DonutSliceInput[],
  maxSlices = 6
): DonutBreakdownResult {
  const positive: DonutSliceInput[] = [];
  let negativeCount = 0;

  for (const item of items) {
    if (!Number.isFinite(item.value)) continue;
    if (item.value > 0) {
      positive.push(item);
    } else if (item.value < 0) {
      negativeCount += 1;
    }
  }

  positive.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'fr'));
  const total = positive.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) {
    return { total: 0, slices: [], negativeCount };
  }

  const limit = Math.max(2, maxSlices);
  const grouped: Array<DonutSliceInput & { isOther: boolean }> =
    positive.length > limit
      ? [
          ...positive.slice(0, limit - 1).map((item) => ({ ...item, isOther: false })),
          {
            id: '__other__',
            label: `Autres (${positive.length - (limit - 1)})`,
            value: positive.slice(limit - 1).reduce((s, item) => s + item.value, 0),
            isOther: true,
          },
        ]
      : positive.map((item) => ({ ...item, isOther: false }));

  let cursor = 0;
  const slices: DonutSlice[] = grouped.map((item, idx) => {
    const fraction = item.value / total;
    const slice: DonutSlice = {
      id: item.id,
      label: item.label,
      value: item.value,
      percent: fraction * 100,
      colorIndex: item.isOther ? 6 : idx % 6,
      isOther: item.isOther,
      secondaryLabel: item.secondaryLabel,
      startFraction: cursor,
      fraction,
    };
    cursor += fraction;
    return slice;
  });

  return { total, slices, negativeCount };
}
