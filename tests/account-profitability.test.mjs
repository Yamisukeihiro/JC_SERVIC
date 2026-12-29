import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSharedAccountsSummary } from '../src/projects/subscriptions/domain/sharedAccounts.ts';
import { mergeRegistryWithSharedGroups } from '../src/projects/subscriptions/domain/emailRegistry.ts';
import {
  computeAccountProfitability,
  inferSeatDurationMonths,
  resolveSeatMonthlyRevenueXof,
} from '../src/projects/subscriptions/domain/accountProfitability.ts';

const CATALOGUE_PRICES = [
  { productId: 'prod-netflix', productName: 'Netflix 4K Ultra HD', duration: '1 mois', months: 1, unitPrice: 3500 },
  { productId: 'prod-netflix', productName: 'Netflix 4K Ultra HD', duration: '3 mois', months: 3, unitPrice: 9500 },
  { productId: 'prod-chatgpt', productName: 'ChatGPT Plus', duration: '1 mois', months: 1, unitPrice: 6000 },
  { productId: 'prod-canva', productName: 'Canva Pro', duration: '1 mois', months: 1, unitPrice: 2500 },
  { productId: 'prod-canva', productName: 'Canva Pro', duration: '12 mois', months: 12, unitPrice: 15000 },
];

test('monthly seat revenue prorates short plans and excludes annual sales', () => {
  assert.equal(
    inferSeatDurationMonths({
      historical_label: 'Netflix 4K Ultra HD',
      formula_label: '3 mois',
    }),
    3
  );
  assert.equal(
    inferSeatDurationMonths({
      historical_label: 'Canva Pro',
      displayed_formula_label: 'Canva Pro — 12 mois',
    }),
    12
  );

  // Direct catalogue_price on 3-month plan: 9500 / 3 = 3167
  const nf3 = resolveSeatMonthlyRevenueXof(
    {
      id: 's1',
      customer_id: 'c1',
      customer_name: 'Client A',
      phone: '',
      status: 'active',
      historical_label: 'Netflix 4K Ultra HD',
      formula_label: '3 mois',
      catalogue_price: 9500,
      assigned_email: 'nf1@jc.bf',
    },
    CATALOGUE_PRICES
  );
  assert.equal(nf3, 3167);

  // A 12-month catalogue plan contributes no recurring income.
  const canva12 = resolveSeatMonthlyRevenueXof(
    {
      id: 's2',
      customer_id: 'c2',
      customer_name: 'Client B',
      phone: '',
      status: 'active',
      product_id: 'prod-canva',
      historical_label: 'Canva Pro',
      formula_label: '12 mois',
      assigned_email: 'cv1@jc.bf',
    },
    CATALOGUE_PRICES
  );
  assert.equal(canva12, 0);
});

test('computeAccountProfitability classifies profitable, deficit, cost_missing, and reserve_idle accounts', () => {
  const rows = [
    // Netflix #1: 3 seats = 3500 + 3167 + 3500 = 10167 vs cost 9000 => +1167 (profitable)
    {
      id: 'sub-1',
      customer_id: 'c1',
      customer_name: 'Aminata',
      phone: '',
      status: 'active',
      product_id: 'prod-netflix',
      historical_label: 'Netflix 4K Ultra HD',
      formula_label: '1 mois',
      catalogue_price: 3500,
      assigned_email: 'netflix.famille1@jcservices.bf',
    },
    {
      id: 'sub-2',
      customer_id: 'c2',
      customer_name: 'Abdoulaye',
      phone: '',
      status: 'active',
      product_id: 'prod-netflix',
      historical_label: 'Netflix 4K Ultra HD',
      formula_label: '3 mois',
      catalogue_price: 9500,
      assigned_email: 'netflix.famille1@jcservices.bf',
    },
    {
      id: 'sub-3',
      customer_id: 'c3',
      customer_name: 'Souleymane',
      phone: '',
      status: 'pending_activation',
      product_id: 'prod-netflix',
      historical_label: 'Netflix 4K Ultra HD',
      formula_label: '1 mois',
      catalogue_price: 3500,
      assigned_email: 'netflix.famille1@jcservices.bf',
    },
    // Canva #1: no recurring income for this annual seat. Supplier cost remains 6000.
    {
      id: 'sub-4',
      customer_id: 'c4',
      customer_name: 'Rasmata',
      phone: '',
      status: 'active',
      product_id: 'prod-canva',
      historical_label: 'Canva Pro',
      formula_label: '12 mois',
      assigned_email: 'canva.equipe@jcservices.bf',
    },
    // ChatGPT without cost in registry: 1 seat = 6000/mo, cost null => cost_missing
    {
      id: 'sub-5',
      customer_id: 'c5',
      customer_name: 'Fatimata',
      phone: '',
      status: 'active',
      product_id: 'prod-chatgpt',
      historical_label: 'ChatGPT Plus',
      formula_label: '1 mois',
      assigned_email: 'chatgpt.nocost@jcservices.bf',
    },
  ];

  const registry = [
    {
      id: 'r1',
      email: 'netflix.famille1@jcservices.bf',
      service_family: 'Netflix 4K Ultra HD',
      capacity: 5,
      supplier_expires_on: '2027-02-15',
      monthly_cost_xof: 9000,
      status: 'active',
      notes: '',
    },
    {
      id: 'r2',
      email: 'netflix.famille2@jcservices.bf',
      service_family: 'Netflix 4K Ultra HD',
      capacity: 5,
      supplier_expires_on: '2027-03-01',
      monthly_cost_xof: 9000,
      status: 'reserve',
      notes: 'Stock',
    },
    {
      id: 'r3',
      email: 'canva.equipe@jcservices.bf',
      service_family: 'Canva Pro',
      capacity: 5,
      supplier_expires_on: '2027-04-01',
      monthly_cost_xof: 6000,
      status: 'active',
      notes: '',
    },
    {
      id: 'r4',
      email: 'old.retired@jcservices.bf',
      service_family: 'Netflix 4K Ultra HD',
      capacity: 5,
      supplier_expires_on: '2026-10-01',
      monthly_cost_xof: 9000,
      status: 'retired',
      notes: '',
    },
  ];

  const summary = buildSharedAccountsSummary(rows, {}, '2026-12-29');
  const inventory = mergeRegistryWithSharedGroups(summary, registry, '2026-12-29');
  const prof = computeAccountProfitability(inventory.accounts, CATALOGUE_PRICES);

  // Retired account is excluded from live profitability
  assert.equal(prof.accounts.length, 4);

  const nf1 = prof.accounts.find((a) => a.email === 'netflix.famille1@jcservices.bf');
  assert.equal(nf1.monthlyRevenueXof, 10167);
  assert.equal(nf1.monthlyCostXof, 9000);
  assert.equal(nf1.netMarginXof, 1167);
  assert.equal(nf1.profitabilityStatus, 'profitable');
  assert.equal(nf1.breakEvenSeats, 3);

  const canva = prof.accounts.find((a) => a.email === 'canva.equipe@jcservices.bf');
  assert.equal(canva.monthlyRevenueXof, 0);
  assert.equal(canva.pricedSeats, 1);
  assert.equal(canva.unpricedSeats, 0);
  assert.equal(canva.netMarginXof, -6000);
  assert.equal(canva.breakEvenSeats, null);
  assert.equal(canva.potentialRevenueAtFullXof, 0);
  assert.equal(canva.profitabilityStatus, 'loss');
  assert.equal(canva.underfilled, true);
  // Deficit account is ranked first in accounts list
  assert.equal(prof.accounts[0].email, 'canva.equipe@jcservices.bf');

  const reserve = prof.accounts.find((a) => a.email === 'netflix.famille2@jcservices.bf');
  assert.equal(reserve.profitabilityStatus, 'reserve_idle');
  assert.equal(reserve.monthlyRevenueXof, 0);
  assert.equal(reserve.netMarginXof, -9000);
  assert.equal(reserve.breakEvenSeats, 3);

  const nocost = prof.accounts.find((a) => a.email === 'chatgpt.nocost@jcservices.bf');
  assert.equal(nocost.profitabilityStatus, 'cost_missing');
  assert.equal(nocost.netMarginXof, null);

  // Service rollup combines active + reserve Netflix accounts
  const netflixService = prof.byService.find((s) => s.serviceFamily === 'Netflix 4K Ultra HD');
  assert.equal(netflixService.accountCount, 2);
  assert.equal(netflixService.reserveCount, 1);
  assert.equal(netflixService.monthlyRevenueXof, 10167);
  assert.equal(netflixService.monthlyCostXof, 18000);
  assert.equal(netflixService.netMarginXof, -7833);

  assert.equal(prof.deficitCount, 1);
  assert.equal(prof.profitableCount, 1);
  assert.equal(prof.missingCostCount, 1);
  assert.equal(prof.totalMonthlyRevenueXof, 16167);
  assert.equal(prof.totalMonthlyCostXof, 24000);
  assert.equal(prof.totalNetMarginXof, -7833);
});

test('annual and two-year seats never create monthly revenue or a projected monthly catalogue price', () => {
  const price = { productId:'snapchat-annual', productName:'Snapchat+ Exclusif (annuel)', months:12, duration:'1 an (365 jours)', unitPrice:12000 };
  const seat = { historical_label:price.productName, product_id:price.productId, displayed_formula_label:price.duration };
  assert.equal(resolveSeatMonthlyRevenueXof(seat, [price]), 0);
  assert.equal(resolveSeatMonthlyRevenueXof({...seat, catalogue_price:12000}), 0);
  assert.equal(resolveSeatMonthlyRevenueXof({...seat, displayed_formula_label:'2 ans (Remise)', catalogue_price:20000}), 0);
  assert.equal(resolveSeatMonthlyRevenueXof({...seat, displayed_formula_label:'1 mois', formula_label:'1 an', catalogue_price:1700}), 1700);
  const account = { key:'s1', serviceFamily:price.productName, capacity:2, status:'reserve', members:[],
    committedCount:0, occupiedCount:0, occupancyPercent:0, monthlyCostXof:null };
  const reserve = computeAccountProfitability([account], [price]).accounts[0];
  assert.equal(reserve.monthlyRevenueXof, 0);
  assert.equal(reserve.potentialRevenueAtFullXof, null);
});
