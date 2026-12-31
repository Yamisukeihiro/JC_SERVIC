import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readServiceSupplierCosts,
  resolveServiceSupplierCostEntry,
  upsertServiceSupplierCost,
  writeServiceSupplierCosts,
} from '../src/projects/subscriptions/domain/serviceSupplierCosts.ts';
import {
  computeServicePerformanceTable,
  computeSupplierMonthlyCost,
} from '../src/projects/manager/domain/statisticsPricing.ts';
import { computeAccountProfitability } from '../src/projects/subscriptions/domain/accountProfitability.ts';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
  };
}

test('serviceSupplierCosts persists per_subscriber and per_account modes accurately', () => {
  const store = createMemoryStorage();
  let costs = upsertServiceSupplierCost({}, 'Snapchat L', 1500, 'per_subscriber');
  costs = upsertServiceSupplierCost(costs, 'Netflix 4K Ultra HD', 10000, 'per_account');
  writeServiceSupplierCosts(costs, store);

  const reloaded = readServiceSupplierCosts(store);
  const snap = resolveServiceSupplierCostEntry(reloaded, 'Snapchat L — 1 mois');
  assert.deepEqual(snap, {
    serviceFamily: 'Snapchat L',
    monthlyCostXof: 1500,
    billingMode: 'per_subscriber',
  });

  const netflix = resolveServiceSupplierCostEntry(reloaded, 'Netflix 4K Ultra HD');
  assert.deepEqual(netflix, {
    serviceFamily: 'Netflix 4K Ultra HD',
    monthlyCostXof: 10000,
    billingMode: 'per_account',
  });
});

test('computeSupplierMonthlyCost & computeServicePerformanceTable calculate margins for non-mail offers like Snapchat L', () => {
  const subs = [
    {
      id: 'snap-1',
      status: 'active',
      historical_label: 'Snapchat L — 1 mois',
      catalogue_price: 3500,
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
    },
    {
      id: 'snap-2',
      status: 'active',
      historical_label: 'Snapchat L — 1 mois',
      catalogue_price: 3500,
      starts_on: '2026-12-05',
      ends_on: '2027-01-05',
    },
    {
      id: 'snap-3',
      status: 'due_soon',
      historical_label: 'Snapchat L — 1 mois',
      catalogue_price: 3500,
      starts_on: '2026-12-02',
      ends_on: '2027-01-02',
    },
    {
      id: 'nf-1',
      status: 'active',
      historical_label: 'Netflix 4K Ultra HD — 1 mois',
      catalogue_price: 3500,
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
      assigned_email: 'nf1@example.com',
    },
  ];

  const emailAccounts = [
    {
      id: 'acc-1',
      email: 'nf1@example.com',
      service_family: 'Netflix 4K Ultra HD',
      status: 'active',
      monthly_cost_xof: 9000,
      capacity: 5,
    },
  ];

  // Mode 1: per_subscriber for Snapchat L (3 active × 1 500 = 4 500 FCFA)
  const costsPerSub = upsertServiceSupplierCost({}, 'Snapchat L', 1500, 'per_subscriber');

  const supplierSummary = computeSupplierMonthlyCost(emailAccounts, 'all', costsPerSub, subs);
  assert.equal(supplierSummary.totalMonthlyCostXof, 9000 + 4500);

  const snapOnlySummary = computeSupplierMonthlyCost(
    emailAccounts,
    'Snapchat L',
    costsPerSub,
    subs
  );
  assert.equal(snapOnlySummary.totalMonthlyCostXof, 4500);
  assert.equal(snapOnlySummary.costedAccountCount, 1);

  const table = computeServicePerformanceTable(subs, emailAccounts, [], 2026, costsPerSub);
  const snapRow = table.rows.find((r) => r.service === 'Snapchat L');
  assert.ok(snapRow, 'Snapchat L must appear in performance table');
  assert.equal(snapRow.activeCount, 3);
  assert.equal(snapRow.monthlyRevenueXof, 10500);
  assert.equal(snapRow.monthlyCostXof, 4500);
  assert.equal(snapRow.monthlyProfitXof, 6000);
  assert.equal(snapRow.marginPercent, 57);
  assert.equal(snapRow.costSource, 'per_subscriber');
  assert.equal(snapRow.alertKind, 'ok');

  // Mode 2: user switches Snapchat L to flat monthly (per_account) = 3 000 FCFA total
  const costsFlat = upsertServiceSupplierCost({}, 'Snapchat L', 3000, 'per_account');
  const flatTable = computeServicePerformanceTable(subs, emailAccounts, [], 2026, costsFlat);
  const snapFlatRow = flatTable.rows.find((r) => r.service === 'Snapchat L');
  assert.ok(snapFlatRow);
  assert.equal(snapFlatRow.monthlyCostXof, 3000);
  assert.equal(snapFlatRow.monthlyProfitXof, 7500);
  assert.equal(snapFlatRow.costSource, 'service_default');
});

test('computeAccountProfitability includes non-mail offers when unassignedSeats are provided', () => {
  const emailAccounts = [
    {
      key: 'nf1@example.com::netflix',
      registryId: 'r1',
      email: 'nf1@example.com',
      serviceFamily: 'Netflix 4K Ultra HD',
      status: 'active',
      capacity: 5,
      occupiedCount: 2,
      committedCount: 2,
      occupancyPercent: 40,
      monthlyCostXof: 8000,
      isReserveEmpty: false,
      needsAttention: false,
      health: 'available',
      notes: '',
      supplierStart: null,
      supplierEnd: null,
      members: [
        {
          id: 'm1',
          historical_label: 'Netflix 4K Ultra HD — 1 mois',
          catalogue_price: 3500,
        },
        {
          id: 'm2',
          historical_label: 'Netflix 4K Ultra HD — 1 mois',
          catalogue_price: 3500,
        },
      ],
    },
  ];

  const unassignedSeats = [
    {
      id: 'u1',
      historical_label: 'Snapchat L — 1 mois',
      catalogue_price: 4000,
    },
    {
      id: 'u2',
      historical_label: 'Snapchat L — 1 mois',
      catalogue_price: 4000,
    },
  ];

  const costs = upsertServiceSupplierCost({}, 'Snapchat L', 1800, 'per_subscriber');

  const summary = computeAccountProfitability(
    emailAccounts,
    [],
    costs,
    null,
    unassignedSeats
  );

  const snapService = summary.byService.find((s) => s.serviceFamily === 'Snapchat L');
  assert.ok(snapService, 'Snapchat L must appear in Rentabilité par service');
  assert.equal(snapService.isDirectService, true);
  assert.equal(snapService.committedSeats, 2);
  assert.equal(snapService.monthlyRevenueXof, 8000);
  assert.equal(snapService.monthlyCostXof, 3600);
  assert.equal(snapService.netMarginXof, 4400);
  assert.equal(snapService.marginPercent, 55);

  // Portfolio totals include both Netflix (7000 rev, 8000 cost) and Snapchat L (8000 rev, 3600 cost)
  assert.equal(summary.totalMonthlyRevenueXof, 15000);
  assert.equal(summary.totalMonthlyCostXof, 11600);
  assert.equal(summary.totalNetMarginXof, 3400);
});

test('computeServiceCostPreview produces clear formulas and estimated profit for all modes', async () => {
  const { computeServiceCostPreview } = await import(
    '../src/projects/subscriptions/domain/serviceSupplierCosts.ts'
  );

  const snapActive = computeServiceCostPreview({
    unitCostXof: 1500,
    billingMode: 'per_subscriber',
    activeCount: 3,
    totalAccounts: 0,
    monthlyRevenueXof: 10500,
  });
  assert.equal(snapActive.monthlyCostXof, 4500);
  assert.equal(snapActive.estimatedProfitXof, 6000);
  assert.equal(snapActive.estimatedMarginPercent, 57);
  assert.match(snapActive.formulaText, /1 500 F × 3 abonnés actifs = 4 500 F\/mois/);

  const snapZero = computeServiceCostPreview({
    unitCostXof: 1800,
    billingMode: 'per_subscriber',
    activeCount: 0,
    totalAccounts: 0,
    monthlyRevenueXof: 0,
  });
  assert.equal(snapZero.estimatedProfitXof, null);
  assert.match(snapZero.formulaText, /1 800 F par abonné actif/);

  const netflixAccounts = computeServiceCostPreview({
    unitCostXof: 9000,
    billingMode: 'per_account',
    activeCount: 6,
    totalAccounts: 2,
    monthlyRevenueXof: 25000,
  });
  assert.equal(netflixAccounts.monthlyCostXof, 18000);
  assert.equal(netflixAccounts.estimatedProfitXof, 7000);
  assert.equal(netflixAccounts.estimatedMarginPercent, 28);
  assert.match(netflixAccounts.formulaText, /9 000 F × 2 comptes mail = 18 000 F\/mois/);

  const snapAnnual = computeServiceCostPreview({
    unitCostXof: 4200,
    billingMode: 'per_subscriber_annual',
    activeCount: 2,
    totalAccounts: 0,
    monthlyRevenueXof: 1166,
  });
  assert.equal(snapAnnual.monthlyCostXof, 700);
  assert.equal(snapAnnual.estimatedProfitXof, 466);
  assert.equal(snapAnnual.estimatedMarginPercent, 40);
  assert.match(snapAnnual.formulaText, /4 200 F\/an ÷ 12 × 2 abonnés actifs = 700 F\/mois/);
});

test('isPureDurationLabel & resolveSubscriptionOfferName prevent "1 an" / "1 mois" from hiding Snapchat monthly & annual offers', async () => {
  const { isPureDurationLabel, resolveSubscriptionOfferName } = await import(
    '../src/projects/subscriptions/domain/serviceSupplierCosts.ts'
  );
  const { extractAvailableServices, listPeriodClients } = await import(
    '../src/projects/manager/domain/statisticsPricing.ts'
  );

  // Pure duration labels from plans_v2.label must be detected
  for (const dur of [
    '1 an',
    '1 an (365 jours)',
    '1 mois',
    '3 mois (-5%)',
    '6 mois (-10%)',
    '1 article',
    'Formule Complète',
  ]) {
    assert.equal(isPureDurationLabel(dur), true, `Expected "${dur}" to be detected as duration`);
  }

  // Real service names must NOT be flagged as durations
  for (const name of [
    'Snapchat+ Exclusif (annuel)',
    'Snapchat+ Exclusif (mensuel)',
    'Spotify Premium',
    'Netflix 4K Ultra HD',
  ]) {
    assert.equal(isPureDurationLabel(name), false, `Expected "${name}" NOT to be a pure duration`);
  }

  const productNameById = new Map([
    ['snapchat', 'Snapchat+ Exclusif (mensuel)'],
    ['snapchat-annual', 'Snapchat+ Exclusif (annuel)'],
  ]);

  // Real Supabase jc_list_subscriptions_v2 row shapes
  const subs = [
    {
      id: 'snap-an-1',
      customer_id: 'c1',
      customer_name: 'Kouassi Yao',
      status: 'active',
      product_id: 'snapchat-annual',
      displayed_formula_label: '1 an (365 jours)',
      formula_label: '1 an',
      historical_label: 'Snapchat+ Exclusif (annuel)',
      catalogue_price: 7000,
      starts_on: '2026-01-10',
      ends_on: '2027-01-10',
    },
    {
      id: 'snap-an-2',
      customer_id: 'c2',
      customer_name: 'Awa Koné',
      status: 'active',
      product_id: 'snapchat-annual',
      displayed_formula_label: '1 an',
      formula_label: '1 an',
      historical_label: '',
      catalogue_price: 7000,
      starts_on: '2026-02-01',
      ends_on: '2027-02-01',
    },
    {
      id: 'snap-mo-1',
      customer_id: 'c3',
      customer_name: 'Bamba Ali',
      status: 'active',
      product_id: 'snapchat',
      displayed_formula_label: '1 mois',
      formula_label: '1 mois',
      historical_label: 'Snapchat+ Exclusif (mensuel)',
      catalogue_price: 1700,
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
    },
  ];

  assert.equal(resolveSubscriptionOfferName(subs[0], productNameById), 'Snapchat+ Exclusif (annuel)');
  assert.equal(resolveSubscriptionOfferName(subs[1], productNameById), 'Snapchat+ Exclusif (annuel)');
  assert.equal(resolveSubscriptionOfferName(subs[2], productNameById), 'Snapchat+ Exclusif (mensuel)');

  const cataloguePrices = [
    {
      productId: 'snapchat-annual',
      productName: 'Snapchat+ Exclusif (annuel)',
      duration: '1 an (365 jours)',
      months: 12,
      unitPrice: 7000,
    },
    {
      productId: 'snapchat',
      productName: 'Snapchat+ Exclusif (mensuel)',
      duration: '1 mois',
      months: 1,
      unitPrice: 1700,
    },
  ];

  const available = extractAvailableServices(subs, [], cataloguePrices);
  assert.ok(available.includes('Snapchat+ Exclusif (annuel)'));
  assert.ok(available.includes('Snapchat+ Exclusif (mensuel)'));
  assert.equal(available.includes('1 an'), false, 'Must NEVER show "1 an" as a service');
  assert.equal(available.includes('1 mois'), false, 'Must NEVER show "1 mois" as a service');

  // Supplier costs saved under short aliases ("Snapchat annuel" & "Snapchat mensuel") must match safely without colliding
  let costs = upsertServiceSupplierCost({}, 'Snapchat annuel', 4200, 'per_subscriber_annual');
  costs = upsertServiceSupplierCost(costs, 'Snapchat mensuel', 1000, 'per_subscriber');

  const resolvedAnnual = resolveServiceSupplierCostEntry(costs, 'Snapchat+ Exclusif (annuel)');
  assert.equal(resolvedAnnual?.monthlyCostXof, 4200);
  assert.equal(resolvedAnnual?.billingMode, 'per_subscriber_annual');

  const resolvedMonthly = resolveServiceSupplierCostEntry(costs, 'Snapchat+ Exclusif (mensuel)');
  assert.equal(resolvedMonthly?.monthlyCostXof, 1000);
  assert.equal(resolvedMonthly?.billingMode, 'per_subscriber');

  const { buildMonthlyPricingSeries, computeSupplierMonthlyCost } = await import(
    '../src/projects/manager/domain/statisticsPricing.ts'
  );

  // Performance table records annual subscriptions under yearSalesXof & annualActiveCount (never diluted /12 into recurring MRR)
  const table = computeServicePerformanceTable(subs, [], cataloguePrices, 2026, costs);
  assert.equal(table.rows.some((r) => r.service === '1 an' || r.service === '1 mois'), false);

  const annualRow = table.rows.find((r) => r.service === 'Snapchat+ Exclusif (annuel)');
  assert.ok(annualRow, 'Snapchat+ Exclusif (annuel) must appear in performance table');
  assert.equal(annualRow.activeCount, 2);
  assert.equal(annualRow.annualActiveCount, 2);
  assert.equal(annualRow.yearSalesXof, 14000);
  assert.equal(annualRow.monthlyRevenueXof, 0);
  assert.equal(annualRow.monthlyCostXof, 0);
  assert.equal(annualRow.costSource, 'per_subscriber');

  // Monthly series counts each annual sale (7 000 F) & annual purchase (4 200 F) once in its start month (+2 800 F net)
  const annualSubs = subs.filter((s) => s.product_id === 'snapchat-annual');
  const annualSupplier = computeSupplierMonthlyCost([], 'Snapchat+ Exclusif (annuel)', costs, annualSubs);
  const series = buildMonthlyPricingSeries(
    [{ month: '2026-01' }, { month: '2026-02' }, { month: '2026-03' }],
    annualSubs,
    cataloguePrices,
    annualSupplier
  );
  assert.deepEqual(
    series.map((p) => [p.annualSales, p.supplierCost, p.netMargin]),
    [
      [7000, 4200, 2800],
      [7000, 4200, 2800],
      [0, 0, 0],
    ]
  );

  const monthlyRow = table.rows.find((r) => r.service === 'Snapchat+ Exclusif (mensuel)');
  assert.ok(monthlyRow, 'Snapchat+ Exclusif (mensuel) must appear in performance table');
  assert.equal(monthlyRow.activeCount, 1);
  assert.equal(monthlyRow.monthlyRevenueXof, 1700);
  assert.equal(monthlyRow.monthlyCostXof, 1000);
  assert.equal(monthlyRow.monthlyProfitXof, 700);

  // Account profitability reflects Snapchat monthly recurring margin & annual non-recurring accounting without "1 an" / "1 mois"
  const prof = computeAccountProfitability([], cataloguePrices, costs, null, subs);
  const profAnnual = prof.byService.find((s) => s.serviceFamily === 'Snapchat+ Exclusif (annuel)');
  assert.ok(profAnnual);
  assert.equal(profAnnual.monthlyRevenueXof, 0);
  assert.equal(profAnnual.monthlyCostXof, 0);
  assert.equal(profAnnual.netMarginXof, 0);

  const profMonthly = prof.byService.find((s) => s.serviceFamily === 'Snapchat+ Exclusif (mensuel)');
  assert.ok(profMonthly);
  assert.equal(profMonthly.monthlyRevenueXof, 1700);
  assert.equal(profMonthly.monthlyCostXof, 1000);
  assert.equal(profMonthly.netMarginXof, 700);

  // Client list shows real offer name, not bare "1 an"
  const clients = listPeriodClients(subs, cataloguePrices, '2026-01-01', '2026-12-31', 'all');
  assert.ok(
    clients.every((c) => c.service === 'Snapchat+ Exclusif (annuel)' || c.service === 'Snapchat+ Exclusif (mensuel)')
  );
});

test('resolveServiceSupplierCostEntry never cross-matches personnel vs partagé or annuel vs mensuel', () => {
  let costs = upsertServiceSupplierCost({}, 'ChatGPT Plus personnel', 8000, 'per_subscriber');
  costs = upsertServiceSupplierCost(costs, 'Snapchat annuel', 4200, 'per_subscriber_annual');

  assert.equal(resolveServiceSupplierCostEntry(costs, 'ChatGPT Plus partagé'), null);
  assert.equal(resolveServiceSupplierCostEntry(costs, 'Snapchat+ Exclusif (mensuel)'), null);
  assert.equal(resolveServiceSupplierCostEntry(costs, 'ChatGPT Plus personnel')?.monthlyCostXof, 8000);
});


