import assert from 'node:assert/strict';
import test from 'node:test';
import { customerActivityWindow, expiryBuckets } from '../src/projects/manager/domain/subscriptionDashboard.ts';
import {
  buildStatisticsCsv,
  compareYears,
  computeAnnualSummary,
  computeDonutBreakdown,
  computeMonthMetrics,
  computeMonthlyRatesSeries,
  computeNiceAxisTicks,
  computeQuarterlyBreakdown,
  parseCustomerStatisticsSnapshot,
} from '../src/projects/manager/domain/customerStatistics.ts';

const SAMPLE_2026 = {
  today: '2026-04-20',
  year: 2026,
  months: [
    { month: '2025-12', customers: 20, new_customers: 6, renewed: 14, covered: 35 },
    { month: '2026-01', customers: 25, new_customers: 10, renewed: 15, covered: 40 },
    { month: '2026-02', customers: 20, new_customers: 5, renewed: 15, covered: 38 },
    { month: '2026-03', customers: 30, new_customers: 12, renewed: 18, covered: 48 },
    { month: '2026-04', customers: 0, new_customers: 0, renewed: 0, covered: 12 },
  ],
};

const SAMPLE_2025 = [
  { month: '2025-01', customers: 10, new_customers: 4, renewed: 6, covered: 18 },
  { month: '2025-02', customers: 15, new_customers: 5, renewed: 10, covered: 22 },
  { month: '2025-03', customers: 25, new_customers: 9, renewed: 16, covered: 32 },
  { month: '2025-04', customers: 0, new_customers: 0, renewed: 0, covered: 10 },
];

test('parseCustomerStatisticsSnapshot validates payload and rejects malformed responses', () => {
  assert.ok(parseCustomerStatisticsSnapshot(SAMPLE_2026, 2026));
  assert.equal(parseCustomerStatisticsSnapshot(SAMPLE_2026, 2025), null);
  assert.equal(parseCustomerStatisticsSnapshot({ ...SAMPLE_2026, today: 'bad' }, 2026), null);
  assert.equal(
    parseCustomerStatisticsSnapshot(
      {
        ...SAMPLE_2026,
        months: [{ month: '2026-01', customers: -1, new_customers: 0, renewed: 0, covered: 0 }, SAMPLE_2026.months[1]],
      },
      2026
    ),
    null
  );
  assert.equal(
    parseCustomerStatisticsSnapshot(
      { ...SAMPLE_2026, months: [SAMPLE_2026.months[1], SAMPLE_2026.months[1]] },
      2026
    ),
    null
  );
});

test('computeMonthMetrics computes MoM deltas including January vs previous December and handles zero denominators', () => {
  const jan = computeMonthMetrics(SAMPLE_2026.months, '2026-01');
  assert.ok(jan);
  assert.equal(jan.previous?.month, '2025-12');
  assert.equal(jan.deltas.customers.diff, 5);
  assert.equal(jan.deltas.customers.percent, 25);
  assert.equal(jan.renewalRate, 60);
  assert.equal(jan.newShareRate, 40);

  const apr = computeMonthMetrics(SAMPLE_2026.months, '2026-04');
  assert.ok(apr);
  assert.equal(apr.renewalRate, null);
  assert.equal(apr.newShareRate, null);
  assert.equal(apr.deltas.customers.diff, -30);
  assert.equal(apr.deltas.customers.percent, -100);
});

test('computeAnnualSummary, computeQuarterlyBreakdown, and compareYears compute exact aggregates', () => {
  const yearMonths = SAMPLE_2026.months.filter((m) => m.month.startsWith('2026-'));
  const summary = computeAnnualSummary(yearMonths);
  assert.equal(summary.monthCount, 4);
  assert.equal(summary.totalCustomerMonths, 75);
  assert.equal(summary.totalNewCustomers, 27);
  assert.equal(summary.totalRenewed, 48);
  assert.equal(summary.avgCustomersPerMonth, 18.75);
  assert.equal(summary.bestMonth?.month, '2026-03');
  assert.equal(summary.lowestMonth?.month, '2026-04');
  assert.equal(summary.avgRenewalRate, 64);

  const quarters = computeQuarterlyBreakdown(yearMonths);
  assert.equal(quarters.length, 2);
  assert.equal(quarters[0].label, 'T1');
  assert.equal(quarters[0].totalCustomerMonths, 75);
  assert.equal(quarters[0].avgCustomers, 25);
  assert.equal(quarters[0].renewalRate, 64);
  assert.equal(quarters[1].label, 'T2');
  assert.equal(quarters[1].monthCount, 1);
  assert.equal(quarters[1].renewalRate, null);

  const yoy = compareYears(yearMonths, SAMPLE_2025, 3, 2025);
  assert.ok(yoy);
  assert.equal(yoy.sameMonthPrevious?.customers, 25);
  assert.equal(yoy.sameMonthPercent, 20);
  assert.equal(yoy.ytdCurrentCustomers, 75);
  assert.equal(yoy.ytdPreviousCustomers, 50);
  assert.equal(yoy.ytdPercent, 50);
});

test('buildStatisticsCsv formats UTF-8 BOM French CSV safely', () => {
  const yearMonths = SAMPLE_2026.months.filter((m) => m.month.startsWith('2026-'));
  const csv = buildStatisticsCsv(2026, yearMonths);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /Mois;Clients du mois;Nouveaux clients;Renouvellements/);
  assert.match(csv, /2026-01;25;10;15;60,0;40/);
  assert.match(csv, /Total \/ Moy\. 2026;75;27;48;64,0;35/);
});

test('computeNiceAxisTicks, computeMonthlyRatesSeries, and computeDonutBreakdown compute clean chart math', () => {
  const ticksZero = computeNiceAxisTicks(0, 4);
  assert.deepEqual(ticksZero, [0, 1, 2, 3, 4]);

  const ticks37 = computeNiceAxisTicks(37, 4);
  assert.equal(ticks37.length, 5);
  assert.equal(ticks37[0], 0);
  assert.ok(ticks37[4] >= 37);

  const yearMonths = SAMPLE_2026.months.filter((m) => m.month.startsWith('2026-'));
  const rates = computeMonthlyRatesSeries(yearMonths);
  assert.equal(rates.length, 4);
  assert.equal(rates[0].renewalRate, 60);
  assert.equal(rates[0].newShareRate, 40);
  assert.equal(rates[3].renewalRate, null);

  const donut = computeDonutBreakdown({ customers: 25, new_customers: 10, renewed: 15 }, 44);
  assert.equal(donut.renewalPercent, 60);
  assert.equal(donut.newPercent, 40);
  assert.equal(donut.other, 0);
  assert.ok(Math.abs(donut.renewedLength + donut.newLength - donut.circumference) < 0.01);

  const emptyDonut = computeDonutBreakdown({ customers: 0, new_customers: 0, renewed: 0 }, 44);
  assert.equal(emptyDonut.total, 0);
  assert.equal(emptyDonut.renewedLength, 0);
});

test('dashboard uses six calendar months and keeps the most recent December at the year boundary', () => {
  const row = (month, customers) => ({month, customers, renewed:2, new_customers:1, covered:17});
  const current = {year:2027, months:[row('2026-12',9), row('2027-01',12)]};
  const prior = {year:2026, months:['07','08','09','10','11','12'].map((m,i) => row('2026-'+m, i+1))};
  const series = customerActivityWindow('2027-01-15',current,prior);
  assert.deepEqual(series.map(p=>p.month), ['2026-08','2026-09','2026-10','2026-11','2026-12','2027-01']);
  assert.deepEqual(series.map(p=>p.data.customers), [2,3,4,5,9,12]);
  assert.equal(series[5].change.diff,3);
  assert.equal(series[0].change.diff,1);
  assert.equal(series[5].data.renewed,2);
  assert.equal(series[5].data.covered,17);
});

test('missing history stays unavailable rather than turning into zero customers', () => {
  const series = customerActivityWindow('2026-04-20',SAMPLE_2026,null);
  assert.equal(series[0].month,'2025-11');
  assert.equal(series[0].data,null);
  assert.equal(series[1].change.diff,null);
  assert.equal(series[5].data.customers,0);
  assert.equal(series[5].change.diff,-30);
  assert.equal(series[5].data.covered,12);
});

test('dashboard counts each upcoming expiry once and rejects inconsistent cumulative totals', () => {
  const upcoming={within_one_day:2,within_three_days:5,within_seven_days:12};
  assert.deepEqual(expiryBuckets(upcoming,12).map(b=>b.value),[2,3,7]);
  assert.deepEqual(expiryBuckets({...upcoming,within_three_days:2},12).map(b=>b.value),[2,0,10]);
  assert.equal(expiryBuckets(upcoming,11),null);
  assert.equal(expiryBuckets({...upcoming,within_one_day:6},12),null);
  assert.equal(expiryBuckets({...upcoming,within_three_days:-1},12),null);
});
