import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBulkWhatsAppDigest,
  buildClientSubscriptionIndex,
  computeClientPortfolioMetrics,
  computePeriodProgress,
  extractServiceFamilies,
  extractServiceFamily,
  filterClientsBySegment,
  selectActionableRows,
} from '../src/projects/subscriptions/domain/clientSubscriptionInsights.ts';

const TODAY = '2026-12-29';

const sampleSubs = [
  {
    id: 'sub-1',
    customer_id: 'c-1',
    customer_name: 'Aminata Ouédraogo',
    phone: '+22670112233',
    historical_label: 'Netflix 4K — 1 mois',
    state: 'open',
    status: 'active',
    period_id: 'p-1',
    starts_on: '2026-12-10',
    ends_on: '2027-01-10',
    activation_state: 'activated',
    latest_period_id: 'p-1',
    latest_ends_on: '2027-01-10',
    latest_activation_state: 'activated',
  },
  {
    id: 'sub-2',
    customer_id: 'c-1',
    customer_name: 'Aminata Ouédraogo',
    phone: '+22670112233',
    historical_label: 'ChatGPT Plus — 1 mois',
    state: 'open',
    status: 'due_soon',
    period_id: 'p-2',
    starts_on: '2026-12-02',
    ends_on: '2027-01-02',
    activation_state: 'activated',
    latest_period_id: 'p-2',
    latest_ends_on: '2027-01-02',
    latest_activation_state: 'activated',
  },
  {
    id: 'sub-3',
    customer_id: 'c-2',
    customer_name: 'Moussa Kaboré',
    phone: '',
    historical_label: 'Canva Pro — 3 mois',
    state: 'open',
    status: 'pending_activation',
    period_id: 'p-3',
    starts_on: '2026-12-28',
    ends_on: '2027-03-28',
    activation_state: 'pending',
    latest_period_id: 'p-3',
    latest_ends_on: '2027-03-28',
    latest_activation_state: 'pending',
  },
  {
    id: 'sub-4',
    customer_id: 'c-3',
    customer_name: 'Salif Traoré',
    phone: '+22675443322',
    historical_label: 'Netflix 4K — 3 mois',
    state: 'archived',
    status: 'archived',
    period_id: 'p-4',
    starts_on: '2026-09-01',
    ends_on: '2026-12-01',
    activation_state: 'activated',
    latest_period_id: 'p-4',
    latest_ends_on: '2026-12-01',
    latest_activation_state: 'activated',
  },
  {
    id: 'sub-5',
    customer_id: 'c-4',
    customer_name: 'Fatimata Sawadogo',
    phone: '+22676998877',
    historical_label: 'Spotify Premium — 1 mois',
    state: 'open',
    status: 'due_soon',
    period_id: 'p-5a',
    starts_on: '2026-12-01',
    ends_on: '2027-01-01',
    activation_state: 'activated',
    latest_period_id: 'p-5b',
    latest_ends_on: '2027-02-01',
    latest_activation_state: 'activated',
  },
];

const sampleCustomers = [
  { id: 'c-1', name: 'Aminata Ouédraogo', phone: '+22670112233', archived_at: null },
  { id: 'c-2', name: 'Moussa Kaboré', phone: '', archived_at: null },
  { id: 'c-3', name: 'Salif Traoré', phone: '+22675443322', archived_at: null },
  { id: 'c-4', name: 'Fatimata Sawadogo', phone: '+22676998877', archived_at: null },
  { id: 'c-5', name: 'Client Archivé', phone: '+22670000001', archived_at: '2026-11-01T00:00:00Z' },
];

test('extractServiceFamily and extractServiceFamilies normalize offer labels', () => {
  assert.equal(extractServiceFamily('Netflix 4K — 1 mois'), 'Netflix 4K');
  assert.equal(extractServiceFamily('Canva Pro (Annuel)'), 'Canva Pro');
  assert.equal(extractServiceFamily(''), 'Autre');
  assert.deepEqual(extractServiceFamilies(sampleSubs), [
    'Canva Pro',
    'ChatGPT Plus',
    'Netflix 4K',
    'Spotify Premium',
  ]);
});

test('buildClientSubscriptionIndex summarizes multi-subscription health and ignores archived rows', () => {
  const index = buildClientSubscriptionIndex(sampleSubs, TODAY);
  assert.equal(index.has('c-3'), false, 'Archived subscriptions should not count as active portfolio');

  const c1 = index.get('c-1');
  assert.ok(c1);
  assert.equal(c1.totalCount, 2);
  assert.equal(c1.activeCount, 1);
  assert.equal(c1.dueSoonCount, 1);
  assert.equal(c1.health, 'attention');
  assert.equal(c1.nearestEndsOn, '2027-01-02');
  assert.deepEqual(c1.services, ['Netflix 4K', 'ChatGPT Plus']);

  const c2 = index.get('c-2');
  assert.ok(c2);
  assert.equal(c2.pendingCount, 1);
  assert.equal(c2.health, 'pending');

  // c-4 has a later renewed period -> treated as active, not attention
  const c4 = index.get('c-4');
  assert.ok(c4);
  assert.equal(c4.activeCount, 1);
  assert.equal(c4.dueSoonCount, 0);
  assert.equal(c4.health, 'active');
  assert.equal(c4.nearestEndsOn, '2027-02-01');
});

test('computeClientPortfolioMetrics and filterClientsBySegment match operational segments', () => {
  const index = buildClientSubscriptionIndex(sampleSubs, TODAY);
  const metrics = computeClientPortfolioMetrics(sampleCustomers, index);

  assert.equal(metrics.totalActiveClients, 4);
  assert.equal(metrics.clientsWithActiveSub, 2); // c-1, c-4
  assert.equal(metrics.activeCoverageRate, 50);
  assert.equal(metrics.clientsNeedingAttention, 2); // c-1 (due_soon), c-2 (pending)
  assert.equal(metrics.clientsMissingPhone, 1); // c-2

  const activeOnly = sampleCustomers.filter((c) => !c.archived_at);
  assert.deepEqual(
    filterClientsBySegment(activeOnly, index, 'with_active').map((c) => c.id),
    ['c-1', 'c-4']
  );
  assert.deepEqual(
    filterClientsBySegment(activeOnly, index, 'attention').map((c) => c.id),
    ['c-1', 'c-2']
  );
  assert.deepEqual(
    filterClientsBySegment(activeOnly, index, 'no_subscription').map((c) => c.id),
    ['c-3']
  );
  assert.deepEqual(
    filterClientsBySegment(activeOnly, index, 'missing_phone').map((c) => c.id),
    ['c-2']
  );
});

test('computePeriodProgress computes accurate percentages and urgency tones', () => {
  const active = computePeriodProgress('2026-12-01', '2027-01-31', TODAY, 'active');
  assert.ok(active);
  assert.equal(active.tone, 'ok');
  assert.equal(active.daysRemaining, 33);
  assert.equal(active.percentElapsed > 40 && active.percentElapsed < 55, true);

  const urgent = computePeriodProgress('2026-12-01', '2026-12-31', TODAY, 'due_soon');
  assert.ok(urgent);
  assert.equal(urgent.tone, 'danger');
  assert.equal(urgent.daysRemaining, 2);

  const expired = computePeriodProgress('2026-11-29', '2026-12-28', TODAY, 'expired');
  assert.ok(expired);
  assert.equal(expired.tone, 'danger');
  assert.equal(expired.percentElapsed, 100);
  assert.match(expired.label, /Expiré hier/);

  const planned = computePeriodProgress('2027-01-05', '2027-02-05', TODAY, 'planned');
  assert.ok(planned);
  assert.equal(planned.tone, 'info');
  assert.equal(planned.percentElapsed, 0);
  assert.equal(planned.label, 'Débute dans 7 j');

  assert.equal(computePeriodProgress('2026-12-29', '2026-12-29', TODAY), null);
});

test('selectActionableRows and buildBulkWhatsAppDigest respect eligibility and formatting', () => {
  const allIds = new Set(sampleSubs.map((s) => s.id));
  const activatable = selectActionableRows(sampleSubs, allIds, 'activate', TODAY);
  assert.deepEqual(
    activatable.map((r) => r.id),
    ['sub-3']
  );

  const trashable = selectActionableRows(sampleSubs, allIds, 'trash', TODAY);
  assert.equal(trashable.length, 5);

  const digest = buildBulkWhatsAppDigest([sampleSubs[1]], TODAY);
  assert.match(digest, /Aminata Ouédraogo/);
  assert.match(digest, /ChatGPT Plus/);
  assert.match(digest, /https:\/\/wa\.me\/22670112233\?text=/);
});
