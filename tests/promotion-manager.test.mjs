import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSavedPromotion,parsePromotionList,toUtcInput,fromUtcInput,promotionTargetKey} from '../src/projects/catalogue/domain/promotionManager.ts';
import {discountedPrice,validatePromotion} from '../src/projects/catalogue/domain/promotions.ts';
import {
  applyBulkPercentToCustomPrices,
  applyBulkTargetPrice,
  buildCustomPriceCampaigns,
  evaluateCustomPriceEntry,
  parsePromoAmountInput,
} from '../src/projects/catalogue/domain/promotionCustomPrices.ts';
const row={id:'00000000-0000-0000-0000-000000000001',name:'Promotion',enabled:true,version:1,startsAt:'2026-12-11T12:00:00+00:00',endsAt:'2026-12-18T12:00:00+00:00',discount:{kind:'percent',value:20},targets:[{productId:'netflix',duration:'1 mois'}]};
test('normalise les dates Postgres et conserve le numéro de version',()=>{const p=parseSavedPromotion(row);assert.equal(p.startsAt,'2026-12-11T12:00:00.000Z');assert.equal(p.version,1);assert.equal(promotionTargetKey(p.targets[0]),'["netflix","1 mois"]')});
test('refuse les réponses inattendues et les doublons',()=>{for(const p of [{...row,version:0},{...row,id:'bad'},{...row,discount:{kind:'percent',value:100}},{...row,targets:[]},{...row,endsAt:'invalid'}])assert.throws(()=>parseSavedPromotion(p));assert.throws(()=>parsePromotionList([row,row]));assert.deepEqual(parsePromotionList([]),[])});
test('heure locale Ouagadougou explicite, indépendante du fuseau du navigateur',()=>{assert.equal(fromUtcInput('2026-12-11T12:30'),'2026-12-11T12:30:00.000Z');assert.equal(toUtcInput('2026-12-11T12:30:00.000Z'),'2026-12-11T12:30');assert.equal(fromUtcInput('2026-02-30T12:30'),'');assert.equal(fromUtcInput(''),'')});

test('saisie directe du montant promo par service, validation et regroupement en campagnes', () => {
  assert.equal(parsePromoAmountInput('2 000'), 2000);
  assert.equal(parsePromoAmountInput('0'), null);
  assert.equal(parsePromoAmountInput('1500.5'), null);

  const netflix = { productId: 'netflix', duration: '1 mois', regularPrice: 2500, name: 'Netflix' };
  const canva = { productId: 'canva', duration: '1 mois', regularPrice: 1500, name: 'Canva' };
  const chatgpt = { productId: 'chatgpt', duration: '1 mois', regularPrice: 3500, name: 'ChatGPT Plus' };

  const tooHigh = evaluateCustomPriceEntry(netflix, '2500');
  assert.ok(tooHigh.error);
  const okNetflix = evaluateCustomPriceEntry(netflix, '2000');
  assert.equal(okNetflix.error, null);
  assert.equal(okNetflix.savings, 500);
  assert.equal(okNetflix.discountPercent, 20);

  // Bulk target price skips cheaper services cleanly
  const bulk = applyBulkTargetPrice([netflix, canva, chatgpt], '2000');
  assert.equal(bulk.applied, 2);
  assert.equal(bulk.skipped, 1);
  assert.equal(bulk.nextValues[promotionTargetKey(netflix)], '2000');
  assert.equal(bulk.nextValues[promotionTargetKey(chatgpt)], '2000');
  assert.equal(bulk.nextValues[promotionTargetKey(canva)], undefined);

  // Bulk percent prefill computes exact rounded FCFA prices
  const pct = applyBulkPercentToCustomPrices([netflix, canva], 20);
  assert.equal(pct[promotionTargetKey(netflix)], '2000');
  assert.equal(pct[promotionTargetKey(canva)], '1200');

  // Same savings (500 FCFA) across multiple services -> single fixed campaign
  const singleGroup = buildCustomPriceCampaigns({
    baseId: '00000000-0000-0000-0000-000000000010',
    baseVersion: 0,
    baseName: 'Promo Rentrée',
    enabled: true,
    startsAt: '2026-12-11T12:00:00.000Z',
    endsAt: '2026-12-18T12:00:00.000Z',
    entries: [
      evaluateCustomPriceEntry(netflix, '2000'),
      evaluateCustomPriceEntry(canva, '1000'),
    ],
  });
  assert.equal(singleGroup.valid, true);
  assert.equal(singleGroup.campaigns.length, 1);
  assert.equal(singleGroup.campaigns[0].name, 'Promo Rentrée');
  assert.deepEqual(singleGroup.campaigns[0].discount, { kind: 'fixed', value: 500 });
  assert.equal(singleGroup.campaigns[0].targets.length, 2);
  assert.deepEqual(validatePromotion(singleGroup.campaigns[0]), []);

  // Different savings -> splits into exact valid campaigns matching each typed promo amount
  let seq = 20;
  const multiGroup = buildCustomPriceCampaigns({
    baseId: '00000000-0000-0000-0000-000000000011',
    baseVersion: 0,
    baseName: 'Promo Fin d’année',
    enabled: true,
    startsAt: '2026-12-11T12:00:00.000Z',
    endsAt: '2026-12-18T12:00:00.000Z',
    entries: [
      evaluateCustomPriceEntry(netflix, '2000'),
      evaluateCustomPriceEntry(chatgpt, '2800'),
    ],
    makeId: () => `00000000-0000-0000-0000-0000000000${seq++}`,
  });
  assert.equal(multiGroup.valid, true);
  assert.equal(multiGroup.campaigns.length, 2);
  assert.equal(discountedPrice(2500, multiGroup.campaigns[0].discount), 2000);
  assert.equal(discountedPrice(3500, multiGroup.campaigns[1].discount), 2800);
  assert.deepEqual(validatePromotion(multiGroup.campaigns[0]), []);
  assert.deepEqual(validatePromotion(multiGroup.campaigns[1]), []);
});
