import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyActionsInbox,
  buildExpressRenewalPlan,
  formatExpressRenewalMessage,
  suggestSharedAccountsForService,
} from '../src/projects/subscriptions/domain/quickWorkflows.ts';
import { buildSharedAccountsSummary } from '../src/projects/subscriptions/domain/sharedAccounts.ts';

const SAMPLE_PRICES = [
  { product_id: 'prod-netflix', duration: '1 mois', months: 1, unit_price: 3500 },
  { product_id: 'prod-netflix', duration: '3 mois', months: 3, unit_price: 9500 },
  { product_id: 'prod-canva', duration: '14 jours', months: 0, unit_price: 1500 },
];

test('buildExpressRenewalPlan uses catalogue formula and continues from latest end when future', () => {
  const plan = buildExpressRenewalPlan(
    {
      id: 'sub-1',
      customer_id: 'cust-1',
      customer_name: 'Aminata Ouédraogo',
      historical_label: 'Netflix 4K Ultra HD',
      product_id: 'prod-netflix',
      formula_label: '1 mois',
      latest_period_id: 'per-1',
      starts_on: '2026-12-01',
      ends_on: '2027-01-01',
      latest_ends_on: '2027-01-01',
      latest_activation_state: 'activated',
      latest_catalogue_price: 3500,
      state: 'open',
      source: 'manual',
    },
    SAMPLE_PRICES,
    '2026-12-29'
  );

  assert.ok(plan);
  assert.equal(plan.mode, 'catalogue');
  assert.equal(plan.start, '2027-01-01');
  assert.equal(plan.end, '2027-02-01');
  assert.equal(plan.expectedPrice, 3500);
  assert.equal(plan.formulaLabel, '1 mois');
  assert.match(formatExpressRenewalMessage(plan), /3 500 FCFA/);
});

test('buildExpressRenewalPlan starts today when subscription is already expired', () => {
  const plan = buildExpressRenewalPlan(
    {
      id: 'sub-2',
      customer_id: 'cust-2',
      customer_name: 'Issouf Traoré',
      historical_label: 'Netflix 4K Ultra HD',
      product_id: 'prod-netflix',
      formula_label: '3 mois',
      latest_period_id: 'per-2',
      starts_on: '2026-09-10',
      ends_on: '2026-12-10',
      latest_ends_on: '2026-12-10',
      latest_activation_state: 'activated',
      latest_catalogue_price: 9500,
      state: 'open',
      source: 'manual',
    },
    SAMPLE_PRICES,
    '2026-12-29'
  );

  assert.ok(plan);
  assert.equal(plan.start, '2026-12-29');
  assert.equal(plan.end, '2027-03-29');
  assert.equal(plan.expectedPrice, 9500);
});

test('buildExpressRenewalPlan falls back to manual duration inference when not linked to catalogue', () => {
  const plan = buildExpressRenewalPlan(
    {
      id: 'sub-3',
      customer_id: 'cust-3',
      customer_name: 'Mariam Zongo',
      historical_label: 'Abonnement personnalisé',
      product_id: null,
      formula_label: null,
      latest_period_id: 'per-3',
      starts_on: '2026-10-01',
      ends_on: '2027-01-01',
      latest_ends_on: '2027-01-01',
      latest_activation_state: 'activated',
      state: 'open',
      source: 'manual',
    },
    SAMPLE_PRICES,
    '2026-12-29'
  );

  assert.ok(plan);
  assert.equal(plan.mode, 'manual');
  assert.equal(plan.months, 3);
  assert.equal(plan.start, '2027-01-01');
  assert.equal(plan.end, '2027-04-01');
});

test('suggestSharedAccountsForService ranks available covering accounts first and filters by service family', () => {
  const rows = [
    {
      id: 's1',
      customer_name: 'Client A',
      phone: '+22670000001',
      historical_label: 'Netflix 4K Ultra HD',
      status: 'active',
      starts_on: '2026-12-01',
      ends_on: '2027-01-15',
      assigned_email: 'netflix.full@jc.bf',
      capacity: 1,
      supplier_expires_on: '2027-02-15',
    },
    {
      id: 's2',
      customer_name: 'Client B',
      phone: '+22670000002',
      historical_label: 'Netflix 4K Ultra HD',
      status: 'active',
      starts_on: '2026-12-01',
      ends_on: '2027-01-15',
      assigned_email: 'netflix.best@jc.bf',
      capacity: 5,
      supplier_expires_on: '2027-02-20',
    },
    {
      id: 's3',
      customer_name: 'Client C',
      phone: '+22670000003',
      historical_label: 'Netflix 4K Ultra HD',
      status: 'active',
      starts_on: '2026-12-01',
      ends_on: '2027-01-15',
      assigned_email: 'netflix.short@jc.bf',
      capacity: 5,
      supplier_expires_on: '2027-01-05',
    },
    {
      id: 's4',
      customer_name: 'Client D',
      phone: '+22670000004',
      historical_label: 'ChatGPT Plus',
      status: 'active',
      starts_on: '2026-12-01',
      ends_on: '2027-01-15',
      assigned_email: 'chatgpt.team@jc.bf',
      capacity: 4,
      supplier_expires_on: '2027-03-01',
    },
  ];
  const summary = buildSharedAccountsSummary(rows, {}, '2026-12-29');
  const suggestions = suggestSharedAccountsForService(summary.groups, {
    serviceLabel: 'Netflix 4K Ultra HD',
    periodEnd: '2027-01-29',
    today: '2026-12-29',
  });

  assert.equal(suggestions.length, 3);
  assert.equal(suggestions[0].email, 'netflix.best@jc.bf');
  assert.equal(suggestions[0].recommended, true);
  assert.equal(suggestions[0].coversPeriod, true);
  assert.equal(suggestions[1].email, 'netflix.short@jc.bf');
  assert.equal(suggestions[1].coversPeriod, false);
  assert.equal(suggestions[2].email, 'netflix.full@jc.bf');
  assert.equal(suggestions[2].availableSeats, 0);
});

test('buildDailyActionsInbox collects pending activations, urgent deadlines, and supplier alerts', () => {
  const today = '2026-12-29';
  const rows = [
    {
      id: 'pending-1',
      customer_name: 'Moussa Kaboré',
      phone: '+22665883014',
      historical_label: 'Prime Video',
      status: 'pending_activation',
      state: 'open',
      starts_on: '2026-12-29',
      ends_on: '2027-01-28',
      assigned_email: 'prime@jc.bf',
      capacity: 5,
      supplier_expires_on: '2027-03-01',
    },
    {
      id: 'expired-1',
      customer_name: 'Issouf Traoré',
      phone: '+22676441902',
      historical_label: 'Canva Pro',
      status: 'expired',
      state: 'open',
      starts_on: '2026-11-27',
      ends_on: '2026-12-27',
      latest_ends_on: '2026-12-27',
      assigned_email: 'canva@jc.bf',
      capacity: 5,
      supplier_expires_on: '2027-04-01',
    },
    {
      id: 'soon-urgent',
      customer_name: 'Fatimata Sawadogo',
      phone: '+22678216350',
      historical_label: 'ChatGPT Plus',
      status: 'due_soon',
      state: 'open',
      starts_on: '2026-11-30',
      ends_on: '2026-12-30',
      latest_ends_on: '2026-12-30',
      assigned_email: 'chatgpt.warn@jc.bf',
      capacity: 4,
      supplier_expires_on: '2027-01-02',
    },
    {
      id: 'soon-non-urgent',
      customer_name: 'Client Loin',
      phone: '+22670000099',
      historical_label: 'Spotify Premium',
      status: 'due_soon',
      state: 'open',
      starts_on: '2026-12-05',
      ends_on: '2027-01-04',
      latest_ends_on: '2027-01-04',
      assigned_email: 'spotify@jc.bf',
      capacity: 5,
      supplier_expires_on: '2027-05-01',
    },
    {
      id: 'already-renewed',
      customer_id: 'c-ren',
      customer_name: 'Client Renouvelé',
      phone: '+22670000088',
      historical_label: 'Netflix',
      status: 'due_soon',
      state: 'open',
      period_id: 'per-old',
      latest_period_id: 'per-new',
      latest_activation_state: 'activated',
      starts_on: '2026-12-01',
      ends_on: '2026-12-30',
      latest_ends_on: '2027-01-30',
      assigned_email: 'netflix@jc.bf',
      capacity: 5,
      supplier_expires_on: '2027-05-01',
    },
  ];

  const inbox = buildDailyActionsInbox(rows, today);
  assert.equal(inbox.counts.pending, 1);
  assert.equal(inbox.counts.urgent, 2);
  assert.equal(inbox.counts.supplier, 1);
  assert.equal(inbox.counts.total, 4);
  assert.equal(inbox.urgentDeadlines[0].row.id, 'expired-1');
  assert.equal(inbox.urgentDeadlines[0].urgencyTone, 'danger');
  assert.equal(inbox.urgentDeadlines[1].row.id, 'soon-urgent');
  assert.equal(inbox.supplierAlerts[0].group.email, 'chatgpt.warn@jc.bf');
});
