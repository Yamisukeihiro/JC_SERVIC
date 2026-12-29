import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROMOTION_PURGE_CONFIRMATION,
  buildPromotionRelaunchDraft,
  canDeletePromotionPermanently,
  canRelaunchPromotion,
  inferPromotionDurationDays,
  promotionDeleteError,
  promotionDeletePrompt,
} from '../src/projects/catalogue/domain/promotionLifecycle.ts';
import { promotionStatus } from '../src/projects/catalogue/domain/promotions.ts';

const NOW = Date.parse('2026-06-15T12:34:56.789Z');

const sampleExpired = {
  id: 'promo-expired-1',
  version: 3,
  name: 'Promo Rentrée',
  enabled: true,
  startsAt: '2026-05-01T00:00:00.000Z',
  endsAt: '2026-05-11T00:00:00.000Z',
  discount: { kind: 'percent', value: 15 },
  targets: [{ productId: 'prod-netflix', duration: '1 mois' }],
};

const sampleActive = {
  ...sampleExpired,
  id: 'promo-active-1',
  startsAt: '2026-06-10T00:00:00.000Z',
  endsAt: '2026-06-25T00:00:00.000Z',
};

const sampleScheduled = {
  ...sampleExpired,
  id: 'promo-sched-1',
  startsAt: '2026-06-20T00:00:00.000Z',
  endsAt: '2026-06-30T00:00:00.000Z',
};

const sampleDisabled = {
  ...sampleActive,
  id: 'promo-disabled-1',
  enabled: false,
};

test('inferPromotionDurationDays preserves original duration clamped to 1..30 days', () => {
  assert.equal(inferPromotionDurationDays('2026-05-01T00:00:00Z', '2026-05-11T00:00:00Z'), 10);
  assert.equal(inferPromotionDurationDays('2026-01-01T00:00:00Z', '2026-04-01T00:00:00Z'), 30);
  assert.equal(inferPromotionDurationDays('2026-05-01T00:00:00Z', '2026-05-01T06:00:00Z'), 1);
  assert.equal(inferPromotionDurationDays('invalid', '2026-05-11T00:00:00Z'), 7);
});

test('buildPromotionRelaunchDraft sets fresh active dates and preserves campaign identity & targets', () => {
  const relaunched = buildPromotionRelaunchDraft(sampleExpired, NOW);
  assert.equal(relaunched.id, sampleExpired.id);
  assert.equal(relaunched.version, sampleExpired.version);
  assert.equal(relaunched.name, sampleExpired.name);
  assert.equal(relaunched.enabled, true);
  assert.equal(relaunched.startsAt, '2026-06-15T12:34:00.000Z');
  assert.equal(relaunched.endsAt, '2026-06-25T12:34:00.000Z');
  assert.deepEqual(relaunched.discount, sampleExpired.discount);
  assert.deepEqual(relaunched.targets, sampleExpired.targets);
  assert.notEqual(relaunched.targets, sampleExpired.targets);
  assert.equal(promotionStatus(relaunched, NOW), 'active');

  const customDays = buildPromotionRelaunchDraft(sampleExpired, NOW, 3);
  assert.equal(customDays.endsAt, '2026-06-18T12:34:00.000Z');
});

test('canRelaunchPromotion and canDeletePromotionPermanently enforce lifecycle rules', () => {
  assert.equal(canRelaunchPromotion(sampleExpired, NOW), true);
  assert.equal(canRelaunchPromotion(sampleActive, NOW), false);
  assert.equal(canRelaunchPromotion(sampleScheduled, NOW), false);
  assert.equal(canRelaunchPromotion(sampleDisabled, NOW), false);

  assert.equal(canDeletePromotionPermanently(sampleExpired, NOW).allowed, true);
  assert.equal(canDeletePromotionPermanently(sampleDisabled, NOW).allowed, true);

  const activeCheck = canDeletePromotionPermanently(sampleActive, NOW);
  assert.equal(activeCheck.allowed, false);
  assert.match(activeCheck.reason ?? '', /Désactivez/i);

  const schedCheck = canDeletePromotionPermanently(sampleScheduled, NOW);
  assert.equal(schedCheck.allowed, false);
});

test('promotionDeletePrompt and promotionDeleteError provide SUPPRIMER guard and clear feedback', () => {
  const prompt = promotionDeletePrompt('Promo Rentrée');
  assert.equal(prompt.confirmationWord, PROMOTION_PURGE_CONFIRMATION);
  assert.equal(prompt.confirmationWord, 'SUPPRIMER');
  assert.equal(prompt.tone, 'danger');
  assert.match(prompt.message, /irréversible/i);

  assert.match(promotionDeleteError('JC001', 'Disable promotion first'), /Désactivez/i);
  assert.match(promotionDeleteError('40001', 'Promotion changed'), /modifiée ailleurs/i);
  assert.match(promotionDeleteError('22023', 'Invalid confirmation'), /SUPPRIMER/);
  assert.match(promotionDeleteError('P0002', 'Promotion not found'), /déjà supprimée/i);
  assert.match(promotionDeleteError(), /non confirmée/i);
});
