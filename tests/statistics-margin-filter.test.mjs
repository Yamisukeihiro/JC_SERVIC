import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStatisticsCsv } from '../src/projects/manager/domain/customerStatistics.ts';
import {
  buildFilteredCustomerMonths,
  buildMonthlyPricingSeries,
  buildPeriodClientsCsv,
  computeAnnualPricingSummary,
  computeDurationBreakdown,
  computeSelectedMonthPricing,
  computeServicePerformanceTable,
  computeSupplierMonthlyCost,
  computeTopCustomers,
  extractAvailableServices,
  filterSubscriptionsByService,
  listPeriodClients,
  matchesServiceFamily,
} from '../src/projects/manager/domain/statisticsPricing.ts';
import {
  readServiceSupplierCosts,
  removeServiceSupplierCost,
  resolveEffectiveAccountMonthlyCost,
  upsertServiceSupplierCost,
  writeServiceSupplierCosts,
} from '../src/shared/domain/serviceSupplierCosts.ts';
import { computeAccountProfitability } from '../src/projects/subscriptions/domain/accountProfitability.ts';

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

test('monthly pricing series normalizes multi-month revenue against supplier costs and skips phantom deficits on empty months', () => {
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
    // 12 months at 15000 -> 1250/month normalized (ends before June in this test)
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
  // Jan normalized = 3000 + 1250 = 4250; cost = 8000 -> netMargin = -3750
  assert.equal(series[0].normalizedCoveredValue, 4250);
  assert.equal(series[0].supplierCost, 8000);
  assert.equal(series[0].netMargin, -3750);
  assert.equal(series[0].hasSupplierCost, true);

  // Feb normalized = 3000 + 1250 + 6000 = 10250; cost = 8000 -> netMargin = +2250
  assert.equal(series[1].normalizedCoveredValue, 10250);
  assert.equal(series[1].netMargin, 2250);
  assert.equal(series[1].marginPercent, 22);

  // Empty month June must NOT incur a phantom -8000 deficit
  assert.equal(series[2].hasSupplierCost, false);
  assert.equal(series[2].supplierCost, 0);
  assert.equal(series[2].netMargin, null);

  const febAnalysis = computeSelectedMonthPricing(series, '2026-02');
  assert.ok(febAnalysis);
  assert.equal(febAnalysis.netMarginDelta.diff, 6000);

  const annual = computeAnnualPricingSummary(series, supplierCost);
  assert.equal(annual.totalNormalizedCoveredValue, 14500);
  assert.equal(annual.totalAnnualSupplierCost, 16000);
  assert.equal(annual.totalNetMargin, -1500);
  assert.equal(annual.avgMonthlyNetMargin, -750);
  assert.equal(annual.hasSupplierCost, true);

  const durations = computeDurationBreakdown(subs, []);
  assert.equal(durations.totalCount, 3);
  assert.equal(durations.totalValue, 30000);
  assert.equal(durations.totalMonthlyEquivalentValue, 10250);
  assert.deepEqual(
    durations.rows.map((r) => [r.label, r.count, r.monthlyEquivalentValue]),
    [
      ['1 mois', 1, 6000],
      ['3 mois', 1, 3000],
      ['12 mois', 1, 1250],
    ]
  );

  const pricingMap = new Map(series.map((p) => [p.month, p]));
  const csv = buildStatisticsCsv(2026, months, pricingMap);
  assert.ok(
    csv.includes(
      'Revenu mensuel lissé (FCFA);Coût fournisseurs / mois (FCFA);Marge nette estimée (FCFA)'
    )
  );
  assert.ok(csv.includes('4250;8000;-3750'));
  assert.ok(csv.includes('10250;8000;2250'));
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

test('per-service supplier cost defaults persist, cascade to profitability and statistics, and flag seat/deficit alerts', () => {
  const backing = new Map();
  const mockStorage = {
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k, v) => {
      backing.set(k, v);
    },
  };

  let defaults = readServiceSupplierCosts(mockStorage);
  assert.deepEqual(defaults, {});

  defaults = upsertServiceSupplierCost(defaults, 'Spotify Premium', 4500);
  defaults = upsertServiceSupplierCost(defaults, 'Canva Pro', 3000);
  writeServiceSupplierCosts(defaults, mockStorage);

  const reloaded = readServiceSupplierCosts(mockStorage);
  assert.equal(
    resolveEffectiveAccountMonthlyCost(null, 'Spotify Premium', reloaded).costXof,
    4500
  );
  assert.equal(
    resolveEffectiveAccountMonthlyCost(null, 'Spotify Premium', reloaded).source,
    'service'
  );
  assert.equal(
    resolveEffectiveAccountMonthlyCost(5200, 'Spotify Premium', reloaded).costXof,
    5200
  );
  assert.equal(
    resolveEffectiveAccountMonthlyCost(5200, 'Spotify Premium', reloaded).source,
    'account'
  );

  const subs = [
    // Spotify: 1 active seat at 2000/mo vs 4500 service cost -> deficit (-2500), capacity 6 -> 5 free seats
    {
      id: 'sub-sp1',
      customer_id: 'c1',
      customer_name: 'Awa Diallo',
      status: 'active',
      historical_label: 'Spotify Premium — 1 mois',
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
      catalogue_price: 2000,
    },
    // Netflix: 2 active seats at 3500/mo = 7000 vs 5000 account cost -> profitable (+2000), capacity 5 -> 3 free seats
    {
      id: 'sub-nf1',
      customer_id: 'c2',
      customer_name: 'Moussa Kaboré',
      status: 'active',
      historical_label: 'Netflix 4K Ultra HD — 1 mois',
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
      catalogue_price: 3500,
    },
    {
      id: 'sub-nf2',
      customer_id: 'c3',
      customer_name: 'Fatou Sawadogo',
      status: 'active',
      historical_label: 'Netflix 4K Ultra HD — 1 mois',
      starts_on: '2026-12-02',
      ends_on: '2027-01-02',
      catalogue_price: 3500,
    },
    // Canva: active subscription WITHOUT registered email account -> inherits 3000 service default!
    {
      id: 'sub-cv1',
      customer_id: 'c4',
      customer_name: 'Ibrahim Traoré',
      status: 'active',
      historical_label: 'Canva Pro — 1 mois',
      starts_on: '2026-12-03',
      ends_on: '2027-01-03',
      catalogue_price: 4000,
    },
    // Disney+: active subscription with no account cost and no service default -> cost_missing
    {
      id: 'sub-ds1',
      customer_id: 'c5',
      customer_name: 'Kadi Ouédraogo',
      status: 'active',
      historical_label: 'Disney+ — 1 mois',
      starts_on: '2026-12-04',
      ends_on: '2027-01-04',
      catalogue_price: 3000,
    },
  ];

  const emails = [
    { service_family: 'Spotify Premium', status: 'active', monthly_cost_xof: null, capacity: 6 },
    { service_family: 'Netflix 4K Ultra HD', status: 'active', monthly_cost_xof: 5000, capacity: 5 },
    { service_family: 'Disney+', status: 'active', monthly_cost_xof: null, capacity: 4 },
  ];

  // Global supplier cost counts Spotify (4500 default) + Netflix (5000 account) + Canva (3000 active w/o account) = 12500
  const supplierSummary = computeSupplierMonthlyCost(emails, 'all', reloaded, subs);
  assert.equal(supplierSummary.totalMonthlyCostXof, 12500);
  assert.equal(supplierSummary.costedAccountCount, 3);
  assert.equal(supplierSummary.missingCostAccountCount, 1); // Disney+

  const perf = computeServicePerformanceTable(subs, emails, [], 2026, reloaded);
  assert.equal(perf.deficitServiceCount, 1);
  assert.equal(perf.totalFreeSeats, 11); // 5 + 3 + 3

  const spotifyRow = perf.rows.find((r) => r.service === 'Spotify Premium');
  assert.ok(spotifyRow);
  assert.equal(spotifyRow.monthlyCostXof, 4500);
  assert.equal(spotifyRow.monthlyProfitXof, -2500);
  assert.equal(spotifyRow.costSource, 'service_default');
  assert.equal(spotifyRow.totalCapacity, 6);
  assert.equal(spotifyRow.freeSeats, 5);
  assert.equal(spotifyRow.alertKind, 'deficit');

  const netflixRow = perf.rows.find((r) => r.service === 'Netflix 4K Ultra HD');
  assert.ok(netflixRow);
  assert.equal(netflixRow.alertKind, 'free_seats');
  assert.equal(netflixRow.freeSeats, 3);

  const canvaRow = perf.rows.find((r) => r.service === 'Canva Pro');
  assert.ok(canvaRow);
  assert.equal(canvaRow.monthlyCostXof, 3000);
  assert.equal(canvaRow.monthlyProfitXof, 1000);
  assert.equal(canvaRow.costSource, 'service_default');
  assert.equal(canvaRow.alertKind, 'ok');

  const disneyRow = perf.rows.find((r) => r.service === 'Disney+');
  assert.ok(disneyRow);
  assert.equal(disneyRow.alertKind, 'cost_missing');

  // Account profitability panel also inherits service default with costSource === 'service'
  const unifiedAccounts = [
    {
      key: 'sp1',
      email: 'spotify1@jc.local',
      serviceFamily: 'Spotify Premium',
      status: 'active',
      capacity: 6,
      occupiedCount: 1,
      committedCount: 1,
      occupancyPercent: 17,
      monthlyCostXof: null,
      isReserveEmpty: false,
      members: [
        {
          id: 'sub-sp1',
          customer_name: 'Awa Diallo',
          status: 'active',
          historical_label: 'Spotify Premium — 1 mois',
          catalogue_price: 2000,
        },
      ],
    },
  ];
  const prof = computeAccountProfitability(unifiedAccounts, [], reloaded);
  assert.equal(prof.accounts[0].monthlyCostXof, 4500);
  assert.equal(prof.accounts[0].costSource, 'service');
  assert.equal(prof.accounts[0].netMarginXof, -2500);
  assert.equal(prof.accounts[0].profitabilityStatus, 'loss');

  // Removing service cost clears fallback
  const afterRemove = removeServiceSupplierCost(reloaded, 'Spotify Premium');
  assert.equal(resolveEffectiveAccountMonthlyCost(null, 'Spotify Premium', afterRemove).costXof, null);
});

test('listPeriodClients supports single-month and multi-month ranges, covered vs started mode, and safe CSV export', () => {
  const subs = [
    {
      id: 's1',
      customer_id: 'c1',
      customer_name: '=Awa Diallo',
      phone: '+22670000001',
      status: 'active',
      historical_label: 'Netflix 4K Ultra HD — 3 mois',
      starts_on: '2026-10-15',
      ends_on: '2027-01-15',
      catalogue_price: 9000,
    },
    {
      id: 's2',
      customer_id: 'c2',
      customer_name: 'Moussa Kaboré',
      phone: '+22670000002',
      status: 'due_soon',
      historical_label: 'Canva Pro — 1 mois',
      starts_on: '2026-12-02',
      ends_on: '2027-01-02',
      catalogue_price: 4000,
    },
    {
      id: 's3',
      customer_id: 'c3',
      customer_name: 'Fatou Sawadogo',
      phone: '+22670000003',
      status: 'expired',
      historical_label: 'Spotify Premium — 1 mois',
      starts_on: '2026-08-01',
      ends_on: '2026-09-01',
      catalogue_price: 2500,
    },
    {
      id: 's4',
      customer_id: 'c4',
      customer_name: 'Annulé Client',
      phone: '+22670000004',
      status: 'cancelled',
      historical_label: 'Netflix 4K Ultra HD — 1 mois',
      starts_on: '2026-12-05',
      ends_on: '2027-01-05',
      catalogue_price: 3500,
    },
  ];

  // Single month December (covered): includes s1 (runs Oct->Jan) and s2 (starts Dec), excludes s3 (Aug) & s4 (cancelled)
  const decCovered = listPeriodClients(subs, [], '2026-12', '2026-12', 'covered');
  assert.deepEqual(
    decCovered.map((r) => r.subscriptionId),
    ['s2', 's1']
  );

  // Single month December (started): includes only s2
  const decStarted = listPeriodClients(subs, [], '2026-12', '2026-12', 'started');
  assert.deepEqual(
    decStarted.map((r) => r.subscriptionId),
    ['s2']
  );

  // Multi-month August -> December (handles reversed input gracefully too)
  const multiMonth = listPeriodClients(subs, [], '2026-12', '2026-08', 'started');
  assert.deepEqual(
    multiMonth.map((r) => r.subscriptionId),
    ['s2', 's1', 's3']
  );

  // CSV export starts with UTF-8 BOM, uses ';' separator, and neutralizes formula injection (=Awa -> '=Awa)
  const csv = buildPeriodClientsCsv(decCovered, 'Décembre 2026');
  assert.ok(csv.startsWith('\uFEFFPériode;Client;Téléphone;Service;Formule;Statut;Début;Fin;Montant catalogue (FCFA)'));
  assert.ok(csv.includes("Décembre 2026;'=Awa Diallo;'+22670000001;Netflix 4K Ultra HD"));
  assert.ok(csv.includes('Décembre 2026;Moussa Kaboré;\'+22670000002;Canva Pro'));
});

