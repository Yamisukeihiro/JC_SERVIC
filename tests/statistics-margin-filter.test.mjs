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
  subscriptionRowPrice,
  inferSubscriptionDurationMonths,
  resolveNetMarginChartValue,
} from '../src/projects/manager/domain/statisticsPricing.ts';
import {
  readServiceSupplierCosts,
  removeServiceSupplierCost,
  resolveEffectiveAccountMonthlyCost,
  upsertServiceSupplierCost,
  writeServiceSupplierCosts,
} from '../src/projects/subscriptions/domain/serviceSupplierCosts.ts';
import { computeAccountProfitability } from '../src/projects/subscriptions/domain/accountProfitability.ts';
import { buildPeriodClientsExcelSheets } from '../src/projects/manager/domain/statisticsExcelExport.ts';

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
  assert.equal(writeServiceSupplierCosts(defaults, mockStorage), true);
  assert.equal(writeServiceSupplierCosts(defaults, null), false);
  assert.equal(writeServiceSupplierCosts(defaults, {setItem() { throw new Error('quota'); }}), false);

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

test('annual coverage does not cancel an explicitly monthly supplier account', () => {
  const service = 'Snapchat+ Exclusif (annuel)';
  const accounts = [{ service_family: service, status: 'active', monthly_cost_xof: 500 }];
  const subs = [snapchatAnnual];
  const costs = computeSupplierMonthlyCost(accounts, service, {}, subs);
  assert.equal(costs.totalMonthlyCostXof, 500);
  const table = computeServicePerformanceTable(subs, accounts, [], 2026);
  assert.equal(table.rows.length, 1);
  assert.equal(table.rows[0].service, service);
  assert.equal(table.rows[0].costSource, 'accounts');
  assert.equal(table.rows[0].monthlyRevenueXof, 0);
  assert.equal(table.rows[0].monthlyProfitXof, -500);
  const jan = listPeriodClients(subs, [], '2026-01', '2026-01', 'covered');
  const feb = listPeriodClients(subs, [], '2026-02', '2026-02', 'covered');
  assert.equal(jan[0].saleXof, 12000);
  assert.equal(feb[0].service, service);
  assert.equal(feb[0].amountXof, 12000);
  assert.equal(feb[0].saleXof, 0);
  assert.ok(buildPeriodClientsCsv(feb, 'Février').endsWith(';12000;0'));
  const sheet = buildPeriodClientsExcelSheets(feb, 'Février')[0];
  assert.deepEqual(sheet.rows[1].cells.slice(-2).map(c => c.value), [12000, 0]);
  assert.deepEqual(sheet.rows.at(-1).cells.slice(-2), ['', {value: 0, format: 'fcfa'}]);
  assert.equal(listPeriodClients(subs, [], '2026-02', '2026-02', 'started').length, 0);
  const series = buildMonthlyPricingSeries([{month:'2026-01'}, {month:'2026-02'}], subs, [], costs);
  assert.deepEqual(series.map(m => m.netMargin), [11500, -500]);
});

test('annual subscriber purchases occur once per start, including at year boundaries and renewals', () => {
  const service = 'Snapchat+ Exclusif (annuel)';
  const defaults = upsertServiceSupplierCost({}, service, 5000, 'per_subscriber');
  const first = { ...snapchatAnnual, catalogue_price: 8000, starts_on: '2026-12-07', ends_on: '2027-12-07' };
  const second = { ...first, id: 'second', status: 'due_soon' };
  const renewal = { ...first, id: 'renewal', starts_on: first.ends_on, ends_on: '2028-12-07' };
  const subs = [first, second, renewal, { ...first, id: 'void', status: 'cancelled' }];
  const costs = computeSupplierMonthlyCost([], service, defaults, subs);
  const months = Array.from({ length: 14 }, (_, i) => ({
    month: new Date(Date.UTC(2026, 11 + i, 1)).toISOString().slice(0, 7),
  }));
  const series = buildMonthlyPricingSeries(months, subs, [], costs);
  const amounts = p => [p.startedValue, p.normalizedCoveredValue, p.supplierCost, p.netMargin];
  assert.deepEqual(amounts(series[0]), [16000, 0, 10000, 6000]);
  for (const p of series.slice(1, 12)) assert.deepEqual(amounts(p), [0, 0, 0, 0]);
  assert.deepEqual(amounts(series[12]), [8000, 0, 5000, 3000]);
  assert.deepEqual(amounts(series[13]), [0, 0, 0, 0]);
  assert.equal(costs.totalMonthlyCostXof, 0);
  const year = computeAnnualPricingSummary(series.slice(1, 13), costs);
  assert.equal(year.totalAnnualSupplierCost, 5000);
  assert.equal(year.totalNetMargin, 3000);
  const table = computeServicePerformanceTable(subs, [], [], 2026, defaults);
  assert.equal(table.totals.yearSalesXof, 16000);
  assert.equal(table.totals.monthlyCostXof, 0);
  assert.equal(table.totals.monthlyProfitXof, 0);
  assert.equal(table.deficitServiceCount, 0);
  const direct = computeAccountProfitability([], [], defaults, new Set(), [first, second]);
  assert.equal(direct.totalMonthlyRevenueXof, 0);
  assert.equal(direct.totalMonthlyCostXof, 0);
  assert.equal(direct.totalNetMarginXof, 0);
});

test('only recurring subscribers incur recurring seat charges, even within one service or account', () => {
  const service = 'Snapchat+';
  const defaults = upsertServiceSupplierCost({}, service, 700, 'per_subscriber');
  const annual = { ...snapchatAnnual, historical_label: service + ' — 1 an' };
  const monthly = { ...annual, id: 'month', historical_label: service + ' — 1 mois', product_id: 'snapchat',
    displayed_formula_label: '1 mois', catalogue_price: 1700, starts_on: '2026-02-01', ends_on: '2026-03-01' };
  const subs = [annual, monthly];
  const costs = computeSupplierMonthlyCost([], service, defaults, subs);
  assert.equal(costs.totalMonthlyCostXof, 700);
  const months = ['2026-01', '2026-02', '2026-03'].map(month => ({ month }));
  const series = buildMonthlyPricingSeries(months, subs, [], costs);
  assert.deepEqual(series.map(p => p.supplierCost), [700, 700, 0]);
  assert.deepEqual(series.map(p => p.netMargin), [11300, 1000, 0]);
  const serviceRow = computeServicePerformanceTable(subs, [], [], 2026, defaults).rows[0];
  assert.equal(serviceRow.activeCount, 2);
  assert.equal(serviceRow.annualActiveCount, 1);
  assert.equal(serviceRow.monthlyProfitXof, 1000);
  const account = { key:'a', email:'test@example.invalid', status:'active', serviceFamily:service,
    capacity:3, committedCount:2, occupiedCount:2, members:subs, monthlyCostXof:null };
  for (const summary of [computeAccountProfitability([account], [], defaults),
    computeAccountProfitability([], [], defaults, null, subs)]) {
    assert.equal(summary.totalMonthlyCostXof, 700);
    assert.equal(summary.totalNetMarginXof, 1000);
    assert.equal(summary.byService[0].committedSeats, 2);
  }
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

test('resolveNetMarginChartValue includes annualSales when no supplier cost is configured and uses netMargin when costs exist', () => {
  // Annual-only service without supplier cost configured must still chart its start-month annual sale
  const annualOnlyNoCost = resolveNetMarginChartValue(
    { normalizedCoveredValue: 0, annualSales: 12000, netMargin: null, hasSupplierCost: false },
    false
  );
  assert.deepEqual(annualOnlyNoCost, { value: 12000, hasValue: true, totalRevenue: 12000 });

  // Non-start month with zero recurring and zero annual has no bar
  const emptyMonth = resolveNetMarginChartValue(
    { normalizedCoveredValue: 0, annualSales: 0, netMargin: null, hasSupplierCost: false },
    false
  );
  assert.deepEqual(emptyMonth, { value: 0, hasValue: false, totalRevenue: 0 });

  // Mixed recurring + annual with supplier costs uses exact netMargin and exposes totalRevenue for tooltips
  const costedMonth = resolveNetMarginChartValue(
    { normalizedCoveredValue: 3000, annualSales: 7000, netMargin: 4800, hasSupplierCost: true },
    true
  );
  assert.deepEqual(costedMonth, { value: 4800, hasValue: true, totalRevenue: 10000 });
});

