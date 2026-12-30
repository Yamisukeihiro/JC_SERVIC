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
