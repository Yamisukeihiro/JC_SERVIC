import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeActivationRate,
  computeCommercialConversionRate,
  computeContactRate,
  computeRequestTransformationRate,
} from '../src/projects/store/domain/conversionMetrics.ts';

test('contact rate returns "Collecte non configurée" when Umami is inactive and calculates cleanly when configured', () => {
  const unconfigured = computeContactRate({
    umamiConfigured: false,
    measuredVisitors: 100,
    contactVisitors: 15,
  });
  assert.equal(unconfigured.status, 'not_configured');
  assert.equal(unconfigured.displayValue, 'Collecte non configurée');

  const ready = computeContactRate({
    umamiConfigured: true,
    measuredVisitors: 200,
    contactVisitors: 25,
  });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.ratePercent, 12.5);
  assert.equal(ready.displayValue, '12.5 %');
});

test('request transformation rate uses only verified paid requests within same cohort', () => {
  const empty = computeRequestTransformationRate({
    cohortRequests: 0,
    verifiedPaidRequests: 0,
  });
  assert.equal(empty.status, 'unavailable');
  assert.equal(empty.displayValue, 'Données indisponibles');

  const ok = computeRequestTransformationRate({
    cohortRequests: 40,
    verifiedPaidRequests: 14,
  });
  assert.equal(ok.status, 'ready');
  assert.equal(ok.ratePercent, 35);
  assert.equal(ok.displayValue, '35.0 %');
});

test('commercial conversion refuses to mix unattributed Umami visitors with Supabase orders', () => {
  const unattributed = computeCommercialConversionRate({
    umamiConfigured: true,
    reliableAttribution: false,
    measuredVisitors: 500,
    attributableVerifiedBuyers: 12,
  });
  assert.equal(unattributed.status, 'unavailable');
  assert.equal(unattributed.displayValue, 'Données indisponibles');
  assert.equal(unattributed.ratePercent, null);

  const attributed = computeCommercialConversionRate({
    umamiConfigured: true,
    reliableAttribution: true,
    measuredVisitors: 500,
    attributableVerifiedBuyers: 12,
  });
  assert.equal(attributed.status, 'ready');
  assert.equal(attributed.ratePercent, 2.4);
});

test('activation rate strictly separates paid subscriptions from activated subscriptions', () => {
  const rate = computeActivationRate({
    paidSubscriptions: 20,
    activatedSubscriptions: 19,
  });
  assert.equal(rate.status, 'ready');
  assert.equal(rate.ratePercent, 95);
  assert.equal(rate.displayValue, '95.0 %');

  const incoherent = computeActivationRate({
    paidSubscriptions: 5,
    activatedSubscriptions: 6,
  });
  assert.equal(incoherent.status, 'unavailable');
});

import { parseStoreCohort } from '../src/projects/store/domain/conversionMetrics.ts';

test('one request may pay several units, but never counts as several customers', () => {
  const row = { from_day: '2026-12-07', to_day: '2026-12-13', requests: 6, proofs: 2,
    paid: 1, subscriptions: 3, activated: 2 };
  assert.deepEqual(parseStoreCohort(row, 7), row);
  for (const patch of [{ paid: 3 }, { requests: 1 }, { paid: 0 }, { proofs: -1 },
    { activated: 4 }, { to_day: '2026-12-14' }, { from_day: '2026-11-31' }]) {
    assert.equal(parseStoreCohort({ ...row, ...patch }, 7), null);
  }
  assert.equal(parseStoreCohort(row, 1), null);
  assert.ok(parseStoreCohort({ ...row, from_day: row.to_day }, 1));
});

test('zero payments for real requests is a measured zero, no paid subscriptions gives no rate', () => {
  assert.equal(computeRequestTransformationRate({ cohortRequests: 6, verifiedPaidRequests: 0 }).ratePercent, 0);
  assert.equal(computeActivationRate({ paidSubscriptions: 0, activatedSubscriptions: 0 }).ratePercent, null);
});
