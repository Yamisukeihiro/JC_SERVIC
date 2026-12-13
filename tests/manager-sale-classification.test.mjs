import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyProductFormula,
  classifySaleItem,
  computeRenewalPeriod,
  countsAsActiveSubscription,
  evaluateCommercialCycle,
  humanizeAuditEntry,
  orderStatusExplain,
  productNatureLabel,
  saleKindLabel,
} from '../src/projects/manager/domain/saleClassification.ts';

test('classifyProductFormula distinguishes all 5 product natures and never assumes AI is automatically a subscription', () => {
  assert.equal(classifyProductFormula({ months: 1, duration: '1 mois', category: 'ai' }), 'subscription');
  assert.equal(classifyProductFormula({ months: null, duration: 'Achat unique', category: 'ai' }), 'one_time');
  assert.equal(classifyProductFormula({ months: null, duration: 'Licence à vie', category: 'office' }), 'permanent_license');
  assert.equal(classifyProductFormula({ months: null, duration: 'Prestation installation', category: 'ai' }), 'digital_service');
  assert.equal(classifyProductFormula({ months: null, duration: '1 article', category: 'accessories' }), 'physical_accessory');
  assert.equal(productNatureLabel('permanent_license'), 'Licence permanente');
  assert.equal(productNatureLabel('physical_accessory'), 'Accessoire physique');
});

test('classifySaleItem separates recurring subscriptions from one-off purchases', () => {
  assert.equal(classifySaleItem({ months: 1, duration: '1 mois' }), 'subscription');
  assert.equal(classifySaleItem({ months: 12, duration: '12 mois' }), 'subscription');
  assert.equal(classifySaleItem({ months: null, duration: 'Pièce' }), 'one_time');
  assert.equal(classifySaleItem({ months: 0, duration: 'Unique' }), 'one_time');
  assert.equal(classifySaleItem({ months: undefined }), 'one_time');
});

test('saleKindLabel returns clear French labels', () => {
  assert.equal(saleKindLabel('subscription'), 'Abonnement');
  assert.equal(saleKindLabel('one_time'), 'Achat ponctuel');
});

test('countsAsActiveSubscription rejects unpaid inquiries, cancellations, unactivated payments, and one-off goods', () => {
  assert.equal(countsAsActiveSubscription('pending', [{ months: 1 }]), false);
  assert.equal(countsAsActiveSubscription('confirmed', [{ months: 1 }]), false);
  assert.equal(countsAsActiveSubscription('cancelled', [{ months: 3 }]), false);
  assert.equal(countsAsActiveSubscription('fulfilled', [{ months: null }]), false);
  assert.equal(countsAsActiveSubscription('fulfilled', []), false);
  assert.equal(countsAsActiveSubscription('fulfilled', [{ months: 1 }], false), false);
  assert.equal(countsAsActiveSubscription('fulfilled', [{ months: 1 }], true), true);
  assert.equal(
    countsAsActiveSubscription('fulfilled', [{ months: null }, { months: 12 }], true),
    true
  );
});

test('WhatsApp prospect who asks for ChatGPT Plus then changes mind counts zero sale, zero revenue, zero subscription', () => {
  const inquiry = evaluateCommercialCycle({
    orderStatus: 'inquiry',
    paymentStatus: 'unpaid',
    deliveryStatus: 'not_started',
    subscriptionStatus: 'not_applicable',
    items: [{ months: 1, duration: '1 mois', category: 'ai' }],
  });
  assert.equal(inquiry.stage, 'info_request');
  assert.equal(inquiry.countsAsSale, false);
  assert.equal(inquiry.countsAsVerifiedRevenue, false);
  assert.equal(inquiry.countsAsActiveSubscription, false);
  assert.equal(inquiry.canCancel, true);

  const abandoned = evaluateCommercialCycle({
    orderStatus: 'abandoned',
    paymentStatus: 'unpaid',
    deliveryStatus: 'not_started',
    subscriptionStatus: 'not_applicable',
    items: [{ months: 1, duration: '1 mois', category: 'ai' }],
  });
  assert.equal(abandoned.stage, 'abandoned_request');
  assert.equal(abandoned.countsAsSale, false);
  assert.equal(abandoned.countsAsVerifiedRevenue, false);
  assert.equal(abandoned.countsAsActiveSubscription, false);

  const cancelled = evaluateCommercialCycle({
    orderStatus: 'cancelled',
    paymentStatus: 'unpaid',
    deliveryStatus: 'not_started',
    subscriptionStatus: 'not_applicable',
    items: [{ months: 1, duration: '1 mois', category: 'ai' }],
  });
  assert.equal(cancelled.stage, 'cancelled_order');
  assert.equal(cancelled.countsAsActiveSubscription, false);
});

test('submitted proof requires human verification and paid-but-unactivated subscription is never counted as active', () => {
  const proofWaiting = evaluateCommercialCycle({
    orderStatus: 'confirmed',
    paymentStatus: 'proof_submitted',
    deliveryStatus: 'not_started',
    subscriptionStatus: 'not_applicable',
    items: [{ months: 1, duration: '1 mois', category: 'ai' }],
  });
  assert.equal(proofWaiting.stage, 'awaiting_payment');
  assert.equal(proofWaiting.requiresHumanVerification, true);
  assert.equal(proofWaiting.countsAsVerifiedRevenue, false);
  assert.equal(proofWaiting.countsAsActiveSubscription, false);

  const paidNotActivated = evaluateCommercialCycle({
    orderStatus: 'fulfilled',
    paymentStatus: 'verified',
    deliveryStatus: 'pending',
    subscriptionStatus: 'pending_activation',
    items: [{ months: 1, duration: '1 mois', category: 'ai' }],
  });
  assert.equal(paidNotActivated.stage, 'subscription_pending_activation');
  assert.equal(paidNotActivated.countsAsVerifiedRevenue, true);
  assert.equal(paidNotActivated.countsAsActiveSubscription, false);

  const activated = evaluateCommercialCycle({
    orderStatus: 'fulfilled',
    paymentStatus: 'verified',
    deliveryStatus: 'delivered',
    subscriptionStatus: 'active',
    items: [{ months: 1, duration: '1 mois', category: 'ai' }],
  });
  assert.equal(activated.stage, 'subscription_active');
  assert.equal(activated.countsAsActiveSubscription, true);

  const oneOffPaid = evaluateCommercialCycle({
    orderStatus: 'fulfilled',
    paymentStatus: 'verified',
    deliveryStatus: 'delivered',
    subscriptionStatus: 'not_applicable',
    items: [{ months: null, duration: '1 article', category: 'accessories' }],
  });
  assert.equal(oneOffPaid.stage, 'one_time_purchase');
  assert.equal(oneOffPaid.countsAsSale, true);
  assert.equal(oneOffPaid.countsAsVerifiedRevenue, true);
  assert.equal(oneOffPaid.countsAsActiveSubscription, false);

  const refunded = evaluateCommercialCycle({
    orderStatus: 'fulfilled',
    paymentStatus: 'refunded',
    deliveryStatus: 'delivered',
    subscriptionStatus: 'cancelled',
    items: [{ months: 1, duration: '1 mois', category: 'streaming' }],
  });
  assert.equal(refunded.stage, 'refunded');
  assert.equal(refunded.countsAsVerifiedRevenue, false);
  assert.equal(refunded.countsAsActiveSubscription, false);
});

test('computeRenewalPeriod preserves remaining accrued days on early renewal and restarts cleanly after expiry', () => {
  // Early renewal on 2026-05-10 when current period ends 2026-05-25 -> starts 2026-05-25
  const early = computeRenewalPeriod('2026-05-25', '2026-05-10', 1);
  assert.deepEqual(early, { startsOn: '2026-05-25', endsOn: '2026-06-25' });

  // Expired renewal on 2026-05-10 when old period ended 2026-05-01 -> starts 2026-05-10
  const late = computeRenewalPeriod('2026-05-01', '2026-05-10', 3);
  assert.deepEqual(late, { startsOn: '2026-05-10', endsOn: '2026-08-10' });

  // Month-end clamping (Jan 31 + 1 month -> Feb 28 in non-leap year)
  const clamp = computeRenewalPeriod(null, '2026-01-31', 1);
  assert.deepEqual(clamp, { startsOn: '2026-01-31', endsOn: '2026-02-28' });
});

test('humanizeAuditEntry and orderStatusExplain produce plain French messages without technical jargon', () => {
  assert.equal(
    humanizeAuditEntry('payment.manually_verified', '5 000 FCFA'),
    'Paiement vérifié manuellement — 5 000 FCFA'
  );
  assert.equal(humanizeAuditEntry('order.cancelled'), 'Commande annulée (aucun abonnement créé)');
  assert.match(orderStatusExplain('pending'), /ne compte pas comme abonnement/i);
  assert.match(orderStatusExplain('cancelled'), /aucun abonnement/i);
  assert.match(orderStatusExplain('fulfilled'), /Payée et livrée/i);
});

test('fulfilment alone does not imply confirmed activation',()=>assert.equal(countsAsActiveSubscription('fulfilled',[{months:1}]),false));

import { commercialSummary, orderActions } from '../src/projects/manager/domain/settlements.ts';

test('delivery requires a matching, fully verified payment without refund', () => {
  const order = { id: 'a', status: 'confirmed', total: 3000 };
  const receipt = { ...order, received: 3000, refunded: 0, paid: true };
  assert.equal(orderActions(order, receipt).canDeliver, true);
  for (const invalid of [null, {}, { ...receipt, id: 'b' }, { ...receipt, status: 'pending' },
    { ...receipt, received: 1000 }, { ...receipt, refunded: 1 }]) {
    const actions = orderActions(order, invalid);
    assert.ok(!actions.canDeliver && !actions.canCancel && !actions.canPay);
  }
  const partial = orderActions(order, { ...receipt, received: 1000, paid: false });
  assert.ok(partial.canPay && !partial.canCancel && !partial.canDeliver);
  assert.equal(partial.label, 'Acompte reçu');
  const refunded = orderActions(order, { ...receipt, refunded: 2000, paid: false });
  assert.ok(!refunded.canPay && !refunded.canDeliver && !refunded.canCancel);
  const pending = { ...order, status: 'pending' };
  const demand = orderActions(pending, { ...pending, paid: false, received: 0, refunded: 0 });
  assert.ok(demand.canConfirm && demand.canCancel && !demand.canPay && !demand.canDeliver);
});

test('missing or contradictory commercial counters never appear as zero', () => {
  const valid = {today: '2026-12-13', requests: 2, awaiting_payment: 0, paid_orders: 1,
    to_deliver: 1, active_store: 0, active_manual: 1, unverified: 0};
  assert.deepEqual(commercialSummary(valid), valid);
  for (const invalid of [null, {}, { ...valid, to_deliver: 2 }, { ...valid, unverified: -1 },
    { ...valid, active_manual: undefined }]) assert.equal(commercialSummary(invalid), null);
});

test('activation alone cannot substitute for delivery, a formula or verified payment', () => {
  const base = {orderStatus: 'fulfilled', paymentStatus: 'verified', deliveryStatus: 'delivered',
    subscriptionStatus: 'active', items: [{ months: 1 }]};
  for (const change of [{orderStatus: 'confirmed'}, {deliveryStatus: 'pending'}, {items: []},
    {paymentStatus: 'partial'}, {paymentStatus: 'proof_submitted'}]) {
    assert.equal(evaluateCommercialCycle({...base, ...change}).countsAsActiveSubscription, false);
  }
  assert.equal(evaluateCommercialCycle({...base, items: []}).countsAsSale, false);
});
