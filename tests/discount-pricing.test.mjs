import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SERVICES_DATA } from '../src/data/services.ts';
import {
  durationOptions,
  displayDurationLabel,
  unitPriceFor,
} from '../src/domain/catalogue.ts';
import {
  buildGlobalDiscountRows,
  buildOfferTariffPreview,
  computeDiscountedDurationPrice,
  detectOfferDiscounts,
  formatFormulaDisplayLabel,
  formatSignedFCFA,
  inferDiscountPercent,
  isMonthlyMultiFormulaOffer,
  parseDiscountPercent,
} from '../src/projects/catalogue/domain/discountPricing.ts';
import { groupedTargetWithDiscount } from '../src/projects/catalogue/domain/groupedPriceDraft.ts';
import {
  applyHistoricalCatalogue,
  parseHistoricalCatalogue,
} from '../src/projects/catalogue/domain/historicalCatalogue.ts';
import {
  formatSyncTimestamp,
  isStoreSyncEvent,
  publishStoreSync,
  subscribeStoreSync,
} from '../src/shared/domain/storeSync.ts';

const monthsMap = {
  '1 mois': 1,
  '3 mois (-5%)': 3,
  '6 mois (-10%)': 6,
  '1 an (365 jours)': 12,
  '2 ans (Remise)': 24,
};

const makeHistoricalFixture = () =>
  parseHistoricalCatalogue(
    SERVICES_DATA.map((s) => ({
      id: s.id,
      name: s.name,
      category: s.category,
      baseDuration: s.duration,
      basePrice: s.basePrice,
      active: true,
      availability: 'available',
      description: null,
      logo: null,
      mime: null,
      formulas: durationOptions(s).map((o) => ({
        label: o.label,
        months: monthsMap[o.label] ?? null,
        price: unitPriceFor(s, o),
        active: true,
      })),
    })),
    SERVICES_DATA
  );

test('validation stricte des pourcentages entiers (0 à 90 %)', () => {
  assert.equal(parseDiscountPercent(0), 0);
  assert.equal(parseDiscountPercent('5'), 5);
  assert.equal(parseDiscountPercent('15'), 15);
  assert.equal(parseDiscountPercent(90), 90);
  for (const invalid of [-1, 91, 100, 5.5, '', '05', '12.5', 'abc', '-5']) {
    assert.equal(parseDiscountPercent(invalid), null);
  }
});

test('calcul automatique exact des tarifs à 3 et 6 mois et détection des remises', () => {
  assert.equal(computeDiscountedDurationPrice(3000, 3, 5), 8550);
  assert.equal(computeDiscountedDurationPrice(3000, 6, 10), 16200);
  assert.equal(computeDiscountedDurationPrice(3000, 3, 0), 9000);
  assert.equal(computeDiscountedDurationPrice(3000, 3, 8), 8280);
  assert.equal(computeDiscountedDurationPrice(3000, 6, 15), 15300);
  assert.equal(computeDiscountedDurationPrice(3500, 3, 5), 9975);
  assert.equal(computeDiscountedDurationPrice(3500, 6, 10), 18900);
  assert.equal(computeDiscountedDurationPrice(0, 3, 5), null);
  assert.equal(computeDiscountedDurationPrice(3000, 3, 95), null);

  assert.equal(inferDiscountPercent(3000, 8550, 3), 5);
  assert.equal(inferDiscountPercent(3000, 16200, 6), 10);
  assert.equal(inferDiscountPercent(3000, 8280, 3), 8);
  assert.equal(inferDiscountPercent(3000, 15300, 6), 15);
  assert.equal(inferDiscountPercent(3000, 9000, 3), 0);
});

test('prévisualisation individuelle et groupée des tarifs recalculés', () => {
  const offers = makeHistoricalFixture();
  const netflix = offers.find((o) => o.id === 'netflix');
  assert.ok(netflix && isMonthlyMultiFormulaOffer(netflix));
  assert.deepEqual(detectOfferDiscounts(netflix), { discount3m: 5, discount6m: 10 });

  const preview = buildOfferTariffPreview(netflix, 3000, 8, 15);
  const row3 = preview.find((r) => r.label === '3 mois (-5%)');
  const row6 = preview.find((r) => r.label === '6 mois (-10%)');
  assert.equal(row3.nextPrice, 8280);
  assert.equal(row3.delta, -270);
  assert.equal(row3.changed, true);
  assert.equal(row3.displayLabel, '3 mois (−8%)');
  assert.equal(row3.savingsVsMonthly, 720);
  assert.equal(row6.nextPrice, 15300);
  assert.equal(row6.delta, -900);
  assert.equal(row6.displayLabel, '6 mois (−15%)');

  assert.equal(groupedTargetWithDiscount(3000, '3 mois (-5%)', 285, 8, 15), 8280);
  assert.equal(groupedTargetWithDiscount(3000, '6 mois (-10%)', 540, 8, 15), 15300);
  assert.equal(groupedTargetWithDiscount(3000, '1 mois', 100, 8, 15), 3000);
});

test('modification globale et overrides individuels sur toutes les offres mensuelles éligibles', () => {
  const offers = makeHistoricalFixture();
  const eligible = offers.filter(isMonthlyMultiFormulaOffer);
  // Excludes Google One, physical accessories, annual-only offers, and fixed Pack.
  assert.ok(!eligible.some((o) => o.id === 'google-one-400'));
  assert.ok(!eligible.some((o) => o.id === 'canva'));
  assert.ok(!eligible.some((o) => o.id === 'pack-crea'));
  assert.ok(eligible.some((o) => o.id === 'netflix'));

  const drafts = Object.fromEntries(
    eligible.map((o) => [o.id, { discount3m: '8', discount6m: '15' }])
  );
  drafts.netflix = { discount3m: '10', discount6m: '20' };

  const rows = buildGlobalDiscountRows(offers, drafts);
  assert.equal(rows.length, eligible.length);
  assert.ok(rows.every((r) => r.valid && r.changed));
  const nf = rows.find((r) => r.offer.id === 'netflix');
  assert.equal(nf.nextPrice3m, 8100);
  assert.equal(nf.nextPrice6m, 14400);
  assert.equal(nf.delta3m, -450);
  assert.equal(nf.delta6m, -1800);
  assert.equal(formatSignedFCFA(0), '0 FCFA');
  assert.equal(formatFormulaDisplayLabel('3 mois (-5%)', 0), '3 mois (sans remise)');
});

test('displayDurationLabel reflète fidèlement les pourcentages synchronisés sur JC Store', () => {
  const offers = makeHistoricalFixture();
  const nf = offers.find((o) => o.id === 'netflix');
  nf.formulas.find((f) => f.label === '3 mois (-5%)').price = 8280; // -8%
  nf.formulas.find((f) => f.label === '6 mois (-10%)').price = 18000; // 0%
  const live = applyHistoricalCatalogue(offers, SERVICES_DATA).find((s) => s.id === 'netflix');
  const opts = durationOptions(live);
  assert.equal(displayDurationLabel(live, opts[0]), '1 mois');
  assert.equal(displayDurationLabel(live, opts[1]), '3 mois (-8%)');
  assert.equal(displayDurationLabel(live, opts[2]), '6 mois');
});

test('contrat des événements de synchronisation JC Manager ↔ JC Store', () => {
  const received = [];
  const unsubscribe = subscribeStoreSync((ev) => received.push(ev));
  const emitted = publishStoreSync('promotions', 'Promo Rentrée');
  assert.equal(isStoreSyncEvent(emitted), true);
  assert.equal(isStoreSyncEvent({ scope: 'invalid' }), false);
  assert.equal(emitted.scope, 'promotions');
  assert.equal(emitted.source, 'manager');
  assert.match(formatSyncTimestamp(emitted.timestamp), /^\d\d:\d\d:\d\d$/);
  unsubscribe();
});
