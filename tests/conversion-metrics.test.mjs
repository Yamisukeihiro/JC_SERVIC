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
