import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStatisticsCsv } from '../src/projects/manager/domain/customerStatistics.ts';
import {
  buildFilteredCustomerMonths,
  buildMonthlyPricingSeries,
  computeAnnualPricingSummary,
  computeDurationBreakdown,
  computeSelectedMonthPricing,
  computeServicePerformanceTable,
  computeSupplierMonthlyCost,
  computeTopCustomers,
  extractAvailableServices,
  filterSubscriptionsByService,
  matchesServiceFamily,
  subscriptionRowPrice,
  inferSubscriptionDurationMonths,
} from '../src/projects/manager/domain/statisticsPricing.ts';

test('service extraction, filtering, and supplier cost aggregation isolate a single service accurately', () => {
  const subs = [
    {
      id: 's1',
      customer_id: 'c1',
      status: 'active',
      historical_label: 'Netflix 4K Ultra HD — 3 mois',
      starts_on: '2026-01-05',
      ends_on: '2026-04-05',
      catalogue_price: 9000,
    },
    {
      id: 's2',
      customer_id: 'c2',
      status: 'due_soon',
      historical_label: 'Netflix 4K Ultra HD — 1 mois',
      starts_on: '2026-02-01',
      ends_on: '2026-03-01',
      catalogue_price: 3500,
    },
    {
      id: 's3',
      customer_id: 'c3',
      status: 'active',
      historical_label: 'Canva Pro — 12 mois',
      starts_on: '2026-01-10',
      ends_on: '2027-01-10',
      catalogue_price: 15000,
    },
    {
      id: 's4',
      customer_id: 'c4',
      status: 'cancelled',
      historical_label: 'Disney+ — 1 mois',
      starts_on: '2026-01-12',
      ends_on: '2026-02-12',
      catalogue_price: 2500,
    },
  ];

  const emailAccounts = [
    { service_family: 'Netflix 4K Ultra HD', status: 'active', monthly_cost_xof: 4000 },
    { service_family: 'Netflix 4K Ultra HD', status: 'reserve', monthly_cost_xof: 2000 },
    { service_family: 'Netflix 4K Ultra HD', status: 'retired', monthly_cost_xof: 9000 },
    { service_family: 'Canva Pro', status: 'active', monthly_cost_xof: 6000 },
    { service_family: 'Spotify Premium', status: 'active', monthly_cost_xof: null },
  ];

  const services = extractAvailableServices(subs, emailAccounts);
  assert.deepEqual(services, ['Canva Pro', 'Netflix 4K Ultra HD', 'Spotify Premium']);
  assert.equal(matchesServiceFamily('Netflix 4K Ultra HD — 3 mois', 'Netflix 4K Ultra HD'), true);
  assert.equal(matchesServiceFamily('Canva Pro — 12 mois', 'Netflix 4K Ultra HD'), false);

  const netflixSubs = filterSubscriptionsByService(subs, 'Netflix 4K Ultra HD');
  assert.equal(netflixSubs.length, 2);

  // Global supplier cost excludes retired accounts (4000 + 2000 + 6000 = 12000), tracks 1 missing
  const globalCost = computeSupplierMonthlyCost(emailAccounts, 'all');
  assert.equal(globalCost.totalMonthlyCostXof, 12000);
  assert.equal(globalCost.costedAccountCount, 3);
  assert.equal(globalCost.missingCostAccountCount, 1);
  assert.equal(globalCost.totalLiveAccounts, 4);

  // Service-scoped supplier cost for Netflix excludes retired account (4000 + 2000 = 6000)
  const netflixCost = computeSupplierMonthlyCost(emailAccounts, 'Netflix 4K Ultra HD');
  assert.equal(netflixCost.totalMonthlyCostXof, 6000);
  assert.equal(netflixCost.costedAccountCount, 2);
  assert.equal(netflixCost.missingCostAccountCount, 0);

  const templateMonths = [
    { month: '2026-01', customers: 10, new_customers: 4, renewed: 6, covered: 12 },
    { month: '2026-02', customers: 12, new_customers: 5, renewed: 7, covered: 15 },
  ];

  const filteredMonths = buildFilteredCustomerMonths(templateMonths, netflixSubs);
  assert.equal(filteredMonths[0].customers, 1);
  assert.equal(filteredMonths[0].new_customers, 1);
  assert.equal(filteredMonths[0].covered, 1);
  assert.equal(filteredMonths[1].customers, 1);
  assert.equal(filteredMonths[1].covered, 2); // s1 + s2 both overlap February
});

test('margin includes annual sales once, prorates short offers and skips costs on empty months', () => {
  const months = [
    { month: '2026-01', customers: 2, new_customers: 2, renewed: 0, covered: 2 },
    { month: '2026-02', customers: 1, new_customers: 1, renewed: 0, covered: 3 },
    { month: '2026-06', customers: 0, new_customers: 0, renewed: 0, covered: 0 },
  ];

  const subs = [
    // 3 months at 9000 -> 3000/month normalized
    {
      id: '1',
      customer_id: 'c1',
      status: 'active',
      historical_label: 'Netflix 4K Ultra HD — 3 mois',
      starts_on: '2026-01-05',
      ends_on: '2026-04-05',
      catalogue_price: 9000,
    },
    // The annual sale belongs to January even if access is shortened later.
    {
      id: '2',
      customer_id: 'c2',
      status: 'active',
      historical_label: 'Canva Pro — 12 mois',
      starts_on: '2026-01-10',
      ends_on: '2026-05-10',
      catalogue_price: 15000,
    },
    // 1 month at 6000 -> 6000/month normalized (Feb only)
    {
      id: '3',
      customer_id: 'c3',
      status: 'due_soon',
      historical_label: 'ChatGPT Plus — 1 mois',
      starts_on: '2026-02-02',
      ends_on: '2026-03-02',
      catalogue_price: 6000,
    },
  ];

  const supplierCost = {
    totalMonthlyCostXof: 8000,
    costedAccountCount: 2,
    missingCostAccountCount: 0,
    totalLiveAccounts: 2,
  };

  const series = buildMonthlyPricingSeries(months, subs, [], supplierCost);
  // January includes the full annual sale and the quarterly equivalent.
  assert.equal(series[0].startedValue, 24000);
  assert.equal(series[0].annualSales, 15000);
  assert.equal(series[0].normalizedCoveredValue, 3000);
  assert.equal(series[0].supplierCost, 8000);
  assert.equal(series[0].netMargin, 10000);
  assert.equal(series[0].hasSupplierCost, true);

  // February still covers the annual customer but has no annual sale.
  assert.equal(series[1].coveredCount, 3);
  assert.equal(series[1].annualSales, 0);
  assert.equal(series[1].normalizedCoveredValue, 9000);
  assert.equal(series[1].netMargin, 1000);
  assert.equal(series[1].marginPercent, 11);

  // Empty month June must NOT incur a phantom -8000 deficit
  assert.equal(series[2].hasSupplierCost, false);
  assert.equal(series[2].supplierCost, 0);
  assert.equal(series[2].netMargin, null);

  const febAnalysis = computeSelectedMonthPricing(series, '2026-02');
  assert.ok(febAnalysis);
  assert.equal(febAnalysis.netMarginDelta.diff, -9000);

  const annual = computeAnnualPricingSummary(series, supplierCost);
  assert.equal(annual.totalNormalizedCoveredValue, 12000);
  assert.equal(annual.totalAnnualSupplierCost, 16000);
  assert.equal(annual.totalNetMargin, 11000);
  assert.equal(annual.avgMonthlyNetMargin, 5500);
  assert.equal(annual.hasSupplierCost, true);

  const durations = computeDurationBreakdown(subs, []);
  assert.equal(durations.totalCount, 3);
  assert.equal(durations.totalValue, 30000);
  assert.equal(durations.totalMonthlyEquivalentValue, 9000);
  assert.deepEqual(
    durations.rows.map((r) => [r.label, r.count, r.monthlyEquivalentValue]),
    [
      ['1 mois', 1, 6000],
      ['3 mois', 1, 3000],
      ['12 mois', 1, 0],
    ]
  );

  const pricingMap = new Map(series.map((p) => [p.month, p]));
  const csv = buildStatisticsCsv(2026, months, pricingMap);
  assert.ok(
    csv.includes(
      'Dont ventes annuelles (FCFA);Revenu mensuel récurrent (FCFA);Coût fournisseurs / mois (FCFA);Marge nette estimée (FCFA)'
    )
  );
  assert.ok(csv.includes('15000;3000;8000;10000'));
  assert.ok(csv.includes('0;9000;8000;1000'));
});

test('computeServicePerformanceTable and computeTopCustomers summarize per-service profit and loyal clients', () => {
  const subs = [
    {
      id: '1',
      customer_id: 'c1',
      customer_name: 'Awa Diallo',
      phone: '+22670000001',
      status: 'active',
      historical_label: 'Netflix 4K Ultra HD — 1 mois',
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
      catalogue_price: 3500,
    },
    {
      id: '2',
      customer_id: 'c1',
      customer_name: 'Awa Diallo',
      phone: '+22670000001',
      status: 'active',
      historical_label: 'ChatGPT Plus — 1 mois',
      starts_on: '2026-12-02',
      ends_on: '2027-01-02',
      catalogue_price: 6000,
    },
    {
      id: '3',
      customer_id: 'c2',
      customer_name: 'Moussa Kaboré',
      phone: '+22670000002',
      status: 'due_soon',
      historical_label: 'Netflix 4K Ultra HD — 3 mois',
      starts_on: '2026-10-01',
      ends_on: '2027-01-01',
      catalogue_price: 9000,
    },
    {
      id: '4',
      customer_id: 'c3',
      customer_name: 'Annulé Test',
      status: 'cancelled',
      historical_label: 'Netflix 4K Ultra HD — 1 mois',
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
      catalogue_price: 3500,
    },
  ];

  const emails = [
    { service_family: 'Netflix 4K Ultra HD', status: 'active', monthly_cost_xof: 5000 },
    { service_family: 'Netflix 4K Ultra HD', status: 'retired', monthly_cost_xof: 9000 },
    { service_family: 'ChatGPT Plus', status: 'active', monthly_cost_xof: null },
  ];

  const perf = computeServicePerformanceTable(subs, emails, [], 2026);
  assert.equal(perf.rows.length, 2);

  const netflix = perf.rows.find((r) => r.service === 'Netflix 4K Ultra HD');
  assert.ok(netflix);
  assert.equal(netflix.activeCount, 2);
  assert.equal(netflix.monthlyRevenueXof, 6500); // 3500 + 9000/3
  assert.equal(netflix.yearSalesXof, 12500);
  assert.equal(netflix.monthlyCostXof, 5000);
  assert.equal(netflix.monthlyProfitXof, 1500);
  assert.equal(netflix.marginPercent, 23);

  const gpt = perf.rows.find((r) => r.service === 'ChatGPT Plus');
  assert.ok(gpt);
  assert.equal(gpt.activeCount, 1);
  assert.equal(gpt.monthlyRevenueXof, 6000);
  assert.equal(gpt.monthlyProfitXof, null); // no cost entered yet

  assert.equal(perf.totals.activeCount, 3);
  assert.equal(perf.totals.monthlyRevenueXof, 12500);
  assert.equal(perf.totals.monthlyCostXof, 5000);
  assert.equal(perf.totals.monthlyProfitXof, 7500);

  const top = computeTopCustomers(subs, [], 5);
  assert.equal(top.length, 2);
  assert.equal(top[0].name, 'Awa Diallo');
  assert.equal(top[0].totalValueXof, 9500);
  assert.equal(top[0].activeCount, 2);
  assert.deepEqual(top[0].services, ['ChatGPT Plus', 'Netflix 4K Ultra HD']);
  assert.equal(top[1].name, 'Moussa Kaboré');
  assert.equal(top[1].totalValueXof, 9000);
});

const snapchatAnnual = {
  id: 'annual',
  customer_id: 'c1',
  status: 'active',
  product_id: 'snapchat-annual',
  historical_label: 'Snapchat+ Exclusif (annuel) — 1 an (365 jours)',
  displayed_formula_label: '1 an (365 jours)',
  formula_label: '1 an (365 jours)',
  catalogue_price: 12000,
  starts_on: '2026-01-19',
  ends_on: '2027-01-19',
};

test('Snapchat+ annual sale counts once across 13 calendar months, including in the export without costs', () => {
  const template = Array.from({ length: 14 }, (_, i) => ({
    month: new Date(Date.UTC(2026, i, 1)).toISOString().slice(0, 7),
    customers: 0, new_customers: 0, renewed: 0, covered: 0,
  }));
  const subs = [snapchatAnnual];
  const months = buildFilteredCustomerMonths(template, subs);
  assert.deepEqual(months.map(m => m.covered), [...Array(13).fill(1), 0]);
  const series = buildMonthlyPricingSeries(months, subs);
  assert.deepEqual(series.map(m => m.startedValue), [12000, ...Array(13).fill(0)]);
  assert.deepEqual(series.map(m => m.annualSales), [12000, ...Array(13).fill(0)]);
  assert.ok(series.every(m => m.normalizedCoveredValue === 0 && m.netMargin === null));
  assert.ok(series.slice(1).every(m => m.coveredValue === 0 && m.avgTicket === null));
  assert.equal(series[0].avgTicket, 12000);
  assert.equal(computeAnnualPricingSummary(series.slice(0,12)).totalStartedValue, 12000);
  assert.equal(computeAnnualPricingSummary(series.slice(12)).bestValueMonth, null);
  assert.equal(computeDurationBreakdown(subs).totalMonthlyEquivalentValue, 0);
  const service = computeServicePerformanceTable(subs, [], [], 2026);
  assert.equal(service.rows[0].service, 'Snapchat+ Exclusif (annuel)');
  assert.equal(service.rows[0].annualActiveCount, 1);
  assert.equal(service.totals.activeCount, 1);
  assert.equal(service.totals.yearSalesXof, 12000);
  assert.equal(service.totals.monthlyRevenueXof, 0);
  assert.equal(computeServicePerformanceTable(subs, [], [], 2027).totals.yearSalesXof, 0);
  const csv = buildStatisticsCsv(2026, months.slice(0,12), new Map(series.map(p => [p.month,p])));
  const lines = csv.trim().split('\r\n').map(line => line.split(';'));
  const [headers, january, february] = lines;
  const sales = headers.indexOf('Valeur démarrée (FCFA)');
  const annual = headers.indexOf('Dont ventes annuelles (FCFA)');
  const recurring = headers.indexOf('Revenu mensuel récurrent (FCFA)');
  for (const col of [sales, annual]) {
    assert.equal(january[col], '12000');
    assert.equal(february[col], '0');
    assert.equal(lines.at(-1)[col], '12000');
  }
  assert.ok(lines.slice(1).every(line => line[recurring] === '0' && line.length === headers.length));
});

test('annual dates, labels and catalogue rates never inflate monthly figures or borrow a monthly price', () => {
  const monthly = { productId: 'snapchat', productName: 'Snapchat+', months: 1, duration: '1 mois', unitPrice: 1700 };
  const annual = { productId: 'snapchat-annual', productName: 'Snapchat+', months: 12, duration: '1 an (365 jours)', unitPrice: 7000 };
  for (const label of ['1 an', '12 mois', '365 jours', 'Annuel', 'Offre annuelle', '1 année']) {
    const row = { id: 's', status: 'active', historical_label: 'Snapchat+ — ' + label };
    assert.equal(inferSubscriptionDurationMonths(row), 12);
    assert.equal(subscriptionRowPrice(row, [monthly]), null);
    assert.equal(subscriptionRowPrice(row, [monthly, annual]), 7000);
    assert.equal(computeServicePerformanceTable([row], [], [monthly, annual]).totals.monthlyRevenueXof, 0);
  }
  const byDates = { id: 's', status: 'due_soon', historical_label: 'Snapchat+', starts_on: '2027-03-01', ends_on: '2028-03-01' };
  assert.equal(inferSubscriptionDurationMonths(byDates), 12);
  assert.equal(subscriptionRowPrice(byDates, [monthly, annual]), 7000);
  const quarterly = { ...byDates, displayed_formula_label: '3 mois', catalogue_price: 4500 };
  const semiannual = { ...byDates, displayed_formula_label: '6 mois', catalogue_price: 8400 };
  const twoYears = { ...byDates, displayed_formula_label: '2 ans (Remise)', catalogue_price: 12600 };
  const regular = { ...byDates, displayed_formula_label: '1 mois', catalogue_price: 1700 };
  const combined = computeServicePerformanceTable([quarterly, semiannual, byDates, twoYears, regular], [], [monthly, annual], 2027);
  assert.equal(combined.rows.length, 1);
  assert.equal(combined.totals.yearSalesXof, 34200);
  assert.equal(combined.totals.monthlyRevenueXof, 4600);
});

test('the current period stays independent from a future renewal and an annual renewal counts only at its start', () => {
  const first = { ...snapchatAnnual, period_id: 'a', latest_period_id: 'b', latest_catalogue_price: 1700, formula_label: '1 mois' };
  assert.equal(subscriptionRowPrice(first), 12000);
  assert.equal(computeServicePerformanceTable([first], []).totals.monthlyRevenueXof, 0);
  const renewal = { ...snapchatAnnual, id: 'b', starts_on: '2027-01-19', ends_on: '2028-01-19', catalogue_price: 9000 };
  const months = ['2026-12', '2027-01', '2027-02'].map(month => ({month}));
  const series = buildMonthlyPricingSeries(months, [first, renewal, {...renewal, id:'x', status:'cancelled'}]);
  assert.deepEqual(series.map(p => p.startedValue), [0, 9000, 0]);
  assert.deepEqual(series.map(p => p.normalizedCoveredValue), [0, 0, 0]);
});
