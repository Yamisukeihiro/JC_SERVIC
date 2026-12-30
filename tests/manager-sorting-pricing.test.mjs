import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLIENT_SORT_OPTIONS,
  EMAIL_ACCOUNT_SORT_OPTIONS,
  LEGACY_SUBSCRIPTION_SORT_OPTIONS,
  SUBSCRIPTION_V2_SORT_OPTIONS,
  clientOrderColumn,
  effectiveRowPrice,
  sortEmailAccounts,
  sortLegacySubscriptions,
  sortRegisterSubscriptions,
  sortSubscriptionsV2,
} from '../src/projects/manager/domain/managerSorting.ts';
import {
  buildMonthlyPricingSeries,
  computeAnnualPricingSummary,
  computePortfolioValuation,
  computeSelectedMonthPricing,
  extractServiceFamily,
  formatCompactFcfa,
  subscriptionRowPrice,
} from '../src/projects/manager/domain/statisticsPricing.ts';
import { buildStatisticsCsv } from '../src/projects/manager/domain/customerStatistics.ts';

test('clientOrderColumn maps every client sort key to valid Supabase order specs', () => {
  assert.ok(CLIENT_SORT_OPTIONS.length >= 5);
  assert.deepEqual(clientOrderColumn('recent'), { column: 'created_at', ascending: false });
  assert.deepEqual(clientOrderColumn('oldest'), { column: 'created_at', ascending: true });
  assert.deepEqual(clientOrderColumn('name_asc'), { column: 'name', ascending: true });
  assert.deepEqual(clientOrderColumn('name_desc'), { column: 'name', ascending: false });
  assert.deepEqual(clientOrderColumn('phone_asc'), { column: 'phone', ascending: true });
});

test('sortSubscriptionsV2 sorts by expiry, start, customer name, service, and FCFA price', () => {
  assert.equal(SUBSCRIPTION_V2_SORT_OPTIONS[0].value, 'start_desc');
  assert.equal(LEGACY_SUBSCRIPTION_SORT_OPTIONS[0].value, 'start_desc');
  assert.ok(SUBSCRIPTION_V2_SORT_OPTIONS.some((o) => o.value === 'price_desc'));
  assert.ok(SUBSCRIPTION_V2_SORT_OPTIONS.some((o) => o.value === 'expiry_asc'));

  const rows = [
    {
      id: 's1',
      customer_name: 'Zoe Koné',
      historical_label: 'Netflix — 1 mois',
      starts_on: '2026-02-01',
      ends_on: '2026-03-01',
      catalogue_price: 2500,
    },
    {
      id: 's2',
      customer_name: 'Amadou Diallo',
      historical_label: 'ChatGPT Plus — 1 mois',
      starts_on: '2026-04-10',
      ends_on: '2026-05-10',
      latest_catalogue_price: 5500,
      catalogue_price: 5000,
    },
    {
      id: 's3',
      customer_name: 'Béatrice Traoré',
      historical_label: 'Canva Pro — 1 an',
      starts_on: '2026-01-15',
      ends_on: null,
      latest_ends_on: '2027-01-15',
      catalogue_price: null,
    },
  ];

  assert.equal(effectiveRowPrice(rows[1]), 5500);
  assert.equal(effectiveRowPrice(rows[2]), null);

  assert.deepEqual(
    sortSubscriptionsV2(rows, 'default').map((r) => r.id),
    ['s1', 's2', 's3']
  );
  assert.deepEqual(
    sortSubscriptionsV2(rows, 'expiry_asc').map((r) => r.id),
    ['s1', 's2', 's3']
  );
  assert.deepEqual(
    sortSubscriptionsV2(rows, 'expiry_desc').map((r) => r.id),
    ['s3', 's2', 's1']
  );
  assert.deepEqual(
    sortSubscriptionsV2(rows, 'start_desc').map((r) => r.id),
    ['s2', 's1', 's3']
  );
  assert.deepEqual(
    sortSubscriptionsV2(rows, 'name_asc').map((r) => r.id),
    ['s2', 's3', 's1']
  );
  assert.deepEqual(
    sortSubscriptionsV2(rows, 'name_desc').map((r) => r.id),
    ['s1', 's3', 's2']
  );
  assert.deepEqual(
    sortSubscriptionsV2(rows, 'service_asc').map((r) => r.id),
    ['s3', 's2', 's1']
  );
  assert.deepEqual(
    sortSubscriptionsV2(rows, 'price_desc').map((r) => r.id),
    ['s2', 's1', 's3']
  );
  assert.deepEqual(
    sortSubscriptionsV2(rows, 'price_asc').map((r) => r.id),
    ['s1', 's2', 's3']
  );
});

test('sortRegisterSubscriptions and sortLegacySubscriptions handle fallback and legacy shapes', () => {
  assert.ok(LEGACY_SUBSCRIPTION_SORT_OPTIONS.length >= 6);

  const registerRows = [
    { id: 'r1', last_name: 'Kouassi', first_name: 'Jean', service: 'Spotify', starts_on: '2026-01-01', expires_on: '2026-02-01' },
    { id: 'r2', last_name: 'Bamba', first_name: 'Awa', service: 'Netflix', starts_on: '2026-03-01', expires_on: '2026-04-01' },
  ];
  assert.deepEqual(
    sortRegisterSubscriptions(registerRows, 'name_asc').map((r) => r.id),
    ['r2', 'r1']
  );
  assert.deepEqual(
    sortRegisterSubscriptions(registerRows, 'service_asc').map((r) => r.id),
    ['r2', 'r1']
  );
  assert.deepEqual(
    sortRegisterSubscriptions(registerRows, 'expiry_desc').map((r) => r.id),
    ['r2', 'r1']
  );

  const legacyRows = [
    {
      id: 'l1',
      starts_on: '2026-01-05',
      expires_on: '2026-02-05',
      jc_order_items: { product_name: 'YouTube Premium', jc_orders: { jc_customers: { name: 'Yao' } } },
    },
    {
      id: 'l2',
      starts_on: '2026-03-05',
      expires_on: '2026-04-05',
      jc_order_items: { product_name: 'Canva Pro', jc_orders: { jc_customers: { name: 'Aïcha' } } },
    },
  ];
  assert.deepEqual(
    sortLegacySubscriptions(legacyRows, 'name_asc').map((r) => r.id),
    ['l2', 'l1']
  );
  assert.deepEqual(
    sortLegacySubscriptions(legacyRows, 'service_asc').map((r) => r.id),
    ['l2', 'l1']
  );
  assert.deepEqual(
    sortLegacySubscriptions(legacyRows, 'start_desc').map((r) => r.id),
    ['l2', 'l1']
  );
});

test('sortEmailAccounts defaults to most recent first and supports priority, seats, and alphabetical order', () => {
  assert.equal(EMAIL_ACCOUNT_SORT_OPTIONS[0].value, 'recent');
  const accounts = [
    { key: 'a', email: 'z-old@jc.bf', availableSeats: 1, createdAt: '2026-01-10T10:00:00Z' },
    { key: 'b', email: 'm-new@jc.bf', availableSeats: 4, createdAt: '2026-05-01T10:00:00Z' },
    { key: 'c', email: 'a-mid@jc.bf', availableSeats: 2, supplierStart: '2026-03-15' },
  ];
  assert.deepEqual(
    sortEmailAccounts(accounts, 'recent').map((a) => a.key),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    sortEmailAccounts(accounts, 'priority').map((a) => a.key),
    ['a', 'b', 'c']
  );
  assert.deepEqual(
    sortEmailAccounts(accounts, 'seats_desc').map((a) => a.key),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    sortEmailAccounts(accounts, 'email_asc').map((a) => a.key),
    ['c', 'b', 'a']
  );
});

test('subscriptionRowPrice resolves direct prices and falls back cleanly to official catalogue prices', () => {
  const catalogue = [
    { productId: 'netflix', productName: 'Netflix', duration: '1 mois', months: 1, unitPrice: 2500 },
    { productId: 'netflix', productName: 'Netflix', duration: '3 mois (-5%)', months: 3, unitPrice: 7125 },
    { productId: 'canva', productName: 'Canva Pro', duration: '1 an (365 jours)', months: 12, unitPrice: 5000 },
  ];

  // Direct catalogue_price wins
  assert.equal(
    subscriptionRowPrice(
      { historical_label: 'Netflix — 1 mois', catalogue_price: 2500, latest_catalogue_price: 3500 },
      catalogue
    ),
    2500
  );
  // Fallback to latest_catalogue_price
  assert.equal(
    subscriptionRowPrice(
      { historical_label: 'Netflix — 1 mois', catalogue_price: null, latest_catalogue_price: 3500 },
      catalogue
    ),
    3500
  );
  // Fallback to catalogue match by label + inferred duration (3 mois)
  assert.equal(
    subscriptionRowPrice(
      {
        historical_label: 'Netflix — 3 mois',
        starts_on: '2026-01-01',
        ends_on: '2026-04-01',
        catalogue_price: null,
      },
      catalogue
    ),
    7125
  );
  // Fallback to catalogue match by date range duration (1 year)
  assert.equal(
    subscriptionRowPrice(
      {
        historical_label: 'Canva Pro',
        starts_on: '2026-01-01',
        ends_on: '2027-01-01',
        catalogue_price: null,
      },
      catalogue
    ),
    5000
  );
  // Unknown custom service without price remains null
  assert.equal(
    subscriptionRowPrice(
      { historical_label: 'Service hors grille', catalogue_price: null },
      catalogue
    ),
    null
  );
});

test('statisticsPricing computes monthly started/covered values, deltas, and portfolio valuation without direct payment', () => {
  assert.equal(extractServiceFamily('Netflix — 1 mois (1 écran)'), 'Netflix');
  assert.equal(extractServiceFamily('  ChatGPT Plus - Partagé '), 'ChatGPT Plus');

  const catalogue = [
    { productId: 'netflix', productName: 'Netflix', duration: '1 mois', months: 1, unitPrice: 2500 },
    { productId: 'chatgpt', productName: 'ChatGPT Plus', duration: '1 mois', months: 1, unitPrice: 5000 },
  ];

  const months = [
    { month: '2026-01', customers: 2, new_customers: 2, renewed: 0, covered: 2 },
    { month: '2026-02', customers: 2, new_customers: 1, renewed: 1, covered: 3 },
  ];

  const subs = [
    // Started in Jan and spans across Feb (3 months) -> counted in Jan started + Jan & Feb covered
    {
      id: '1',
      status: 'active',
      historical_label: 'Netflix — 3 mois',
      starts_on: '2026-01-10',
      ends_on: '2026-04-10',
      catalogue_price: 7000,
    },
    // Expired in Jan -> counted in Jan started + Jan covered + expired portfolio
    {
      id: '2',
      status: 'expired',
      historical_label: 'Canva Pro — 1 mois',
      starts_on: '2026-01-02',
      ends_on: '2026-02-01',
      catalogue_price: 2000,
    },
    // Due soon, started in Feb, matched via catalogue fallback (no catalogue_price stored)
    {
      id: '3',
      status: 'due_soon',
      historical_label: 'ChatGPT Plus — 1 mois',
      starts_on: '2026-02-05',
      ends_on: '2026-03-05',
      catalogue_price: null,
    },
    // Active unpriced custom service
    {
      id: '4',
      status: 'active',
      historical_label: 'Offre sur mesure',
      starts_on: '2026-02-10',
      ends_on: '2026-03-10',
      catalogue_price: null,
    },
    // Cancelled -> ignored everywhere
    {
      id: '5',
      status: 'cancelled',
      historical_label: 'Netflix — 1 mois',
      starts_on: '2026-02-14',
      ends_on: '2026-03-14',
      catalogue_price: 2500,
    },
  ];

  const series = buildMonthlyPricingSeries(months, subs, catalogue);
  assert.equal(series.length, 2);

  // Jan: sub 1 (7000) + sub 2 (2000) = 9000 started & covered, avgTicket = 4500
  assert.equal(series[0].startedValue, 9000);
  assert.equal(series[0].coveredValue, 9000);
  assert.equal(series[0].startedCount, 2);
  assert.equal(series[0].avgTicket, 4500);

  // Feb: sub 3 (5000 inferred) started; sub 1 (7000) + sub 3 (5000) = 12000 covered
  assert.equal(series[1].startedValue, 5000);
  assert.equal(series[1].coveredValue, 12000);
  assert.equal(series[1].startedCount, 1);
  assert.equal(series[1].avgTicket, 5000);

  const febAnalysis = computeSelectedMonthPricing(series, '2026-02');
  assert.ok(febAnalysis);
  assert.equal(febAnalysis.startedDelta.diff, -4000);
  assert.equal(febAnalysis.coveredDelta.diff, 3000);

  const annual = computeAnnualPricingSummary(series);
  assert.equal(annual.totalStartedValue, 14000);
  assert.equal(annual.avgMonthlyStartedValue, 7000);
  assert.equal(annual.avgMonthlyCoveredValue, 10500);
  assert.equal(annual.bestValueMonth?.month, '2026-01');
  assert.equal(annual.hasPricingData, true);

  const portfolio = computePortfolioValuation(subs, catalogue, 5);
  assert.equal(portfolio.activeCount, 2); // sub 1 + sub 3
  assert.equal(portfolio.activeValue, 12000);
  assert.equal(portfolio.unpricedActiveCount, 1); // sub 4
  assert.equal(portfolio.dueSoonCount, 1);
  assert.equal(portfolio.dueSoonValue, 5000);
  assert.equal(portfolio.expiredCount, 1);
  assert.equal(portfolio.expiredValue, 2000);
  assert.equal(portfolio.topServices[0].service, 'Netflix');
  assert.equal(portfolio.topServices[0].totalValue, 7000);
  assert.equal(portfolio.topServices[1].service, 'ChatGPT Plus');
  assert.equal(portfolio.topServices[1].totalValue, 5000);

  assert.match(formatCompactFcfa(1250000), /M$/);
  assert.match(formatCompactFcfa(45000), /k$/);
  assert.equal(formatCompactFcfa(2500), (2500).toLocaleString('fr-FR'));
});

test('buildStatisticsCsv appends catalogue FCFA columns with zero direct-payment references', () => {
  const months = [
    { month: '2026-01', customers: 10, new_customers: 4, renewed: 6, covered: 14 },
  ];
  const pricingMap = new Map([
    [
      '2026-01',
      {
        startedValue: 45000,
        coveredValue: 72000,
        startedCount: 9,
        avgTicket: 5000,
      },
    ],
  ]);

  const csvPlain = buildStatisticsCsv(2026, months);
  assert.ok(!csvPlain.includes('Valeur démarrée (FCFA)'));

  const csvWithPricing = buildStatisticsCsv(2026, months, pricingMap);
  assert.ok(!csvWithPricing.includes('Encaissements'));
  assert.ok(!csvWithPricing.includes('Dépenses'));
  assert.ok(
    csvWithPricing.includes(
      'Valeur démarrée (FCFA);Valeur active du mois (FCFA);Panier moyen (FCFA);Abonnements tarifés'
    )
  );
  assert.ok(csvWithPricing.includes('45000;72000;5000;9'));
});
