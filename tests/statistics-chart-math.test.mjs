import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDonutBreakdown,
  buildSmoothAreaPath,
  buildSmoothSplinePath,
  computeSeriesAverage,
} from '../src/projects/manager/domain/statisticsChartMath.ts';

test('buildSmoothSplinePath produces monotone cubic Bézier segments without overshooting zero', () => {
  assert.equal(buildSmoothSplinePath([]), '');
  assert.equal(buildSmoothSplinePath([{ x: 10, y: 20 }]), 'M 10.0 20.0');
  assert.equal(
    buildSmoothSplinePath([
      { x: 10, y: 20 },
      { x: 50, y: 40 },
    ]),
    'M 10.0 20.0 L 50.0 40.0'
  );

  // Flat zero -> sharp spike -> flat zero (baseline y = 200)
  const path = buildSmoothSplinePath([
    { x: 0, y: 200 },
    { x: 100, y: 200 },
    { x: 200, y: 60 },
    { x: 300, y: 200 },
  ]);
  assert.ok(path.startsWith('M 0.0 200.0 C '));

  // Verify no cubic control point overshoots below the baseline y=200 or above peak y=60
  const controlMatches = [...path.matchAll(/C ([\d.-]+) ([\d.-]+), ([\d.-]+) ([\d.-]+), ([\d.-]+) ([\d.-]+)/g)];
  assert.equal(controlMatches.length, 3);
  for (const m of controlMatches) {
    const c1y = Number(m[2]);
    const c2y = Number(m[4]);
    assert.ok(c1y <= 200.01 && c1y >= 59.99, `c1y out of monotone bounds: ${c1y}`);
    assert.ok(c2y <= 200.01 && c2y >= 59.99, `c2y out of monotone bounds: ${c2y}`);
  }

  const area = buildSmoothAreaPath(
    [
      { x: 0, y: 200 },
      { x: 100, y: 120 },
      { x: 200, y: 80 },
    ],
    200
  );
  assert.ok(area.endsWith('L 200.0 200.0 L 0.0 200.0 Z'));
});

test('computeSeriesAverage ignores trailing zeros by default and handles empty arrays', () => {
  assert.equal(computeSeriesAverage([0, 0, null, undefined]), null);
  assert.equal(computeSeriesAverage([10, 20, 30, 0, 0], true), 20);
  assert.equal(computeSeriesAverage([10, 20, 30, 0, 0], false), 12);
});

test('buildDonutBreakdown sorts descending, collapses tail into Autres, and counts negative rows', () => {
  const res = buildDonutBreakdown(
    [
      { id: 's1', label: 'Netflix', value: 40000 },
      { id: 's2', label: 'Spotify', value: 20000 },
      { id: 's3', label: 'Snapchat+', value: 15000 },
      { id: 's4', label: 'Amazon Prime', value: 10000 },
      { id: 's5', label: 'YouTube', value: 8000 },
      { id: 's6', label: 'ChatGPT', value: 5000 },
      { id: 's7', label: 'Canva', value: 2000 },
      { id: 's8', label: 'Déficit', value: -4000 },
    ],
    6
  );

  assert.equal(res.total, 100000);
  assert.equal(res.negativeCount, 1);
  assert.equal(res.slices.length, 6);
  assert.equal(res.slices[0].label, 'Netflix');
  assert.equal(res.slices[0].percent, 40);
  assert.equal(res.slices[5].isOther, true);
  assert.equal(res.slices[5].label, 'Autres (2)');
  assert.equal(res.slices[5].value, 7000);

  const sumFractions = res.slices.reduce((acc, s) => acc + s.fraction, 0);
  assert.ok(Math.abs(sumFractions - 1) < 1e-9);
});
