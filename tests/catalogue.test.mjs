import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SERVICES_DATA, PAYMENT_METHODS, formatFCFA } from '../src/data/services.ts';
import { durationOptions, productKind, unitPriceFor } from '../src/domain/catalogue.ts';
import { makeCartItem, restoreCart, serializeCart, addCartItem, updateCartQuantity, cartTotals } from '../src/domain/cart.ts';
import { BUSINESS, whatsappUrl } from '../src/config/business.ts';
const get = id => SERVICES_DATA.find(s => s.id === id);
test('26 offres, identifiants uniques, prix et durées valides', () => {
  assert.equal(SERVICES_DATA.length, 26);
  assert.equal(new Set(SERVICES_DATA.map(s=>s.id)).size, 26);
  for (const s of SERVICES_DATA) {
    assert.ok(Number.isSafeInteger(s.basePrice) && s.basePrice > 0);
    assert.equal(durationOptions(s)[0].multiplier, 1);
  }
});
test('quatre accessoires vendus à l’unité, sans remise de durée', () => {
  const physical = SERVICES_DATA.filter(s=>productKind(s)==='physical');
  assert.equal(physical.length,4);
  for (const s of physical) assert.deepEqual(durationOptions(s), [{label:'1 article',multiplier:1,discountPercent:0}]);
});
test('formules mensuelles, annuelles et pack conservées', () => {
  assert.equal(unitPriceFor(get('netflix'),durationOptions(get('netflix'))[1]), Math.round(get('netflix').basePrice*2.85));
  assert.equal(makeCartItem(get('canva'),'1 an').selectedDuration,'1 an (365 jours)');
  assert.equal(makeCartItem(get('pack-crea'),'Pack Formule').selectedDuration,'Formule Complète');
});
test('ajouts immuables, fusion, quantité et total', () => {
  const item=makeCartItem(get('netflix'));
  const first=[item]; const next=addCartItem(first,item);
  assert.equal(first[0].quantity,1); assert.equal(next[0].quantity,2);
  assert.equal(cartTotals(next).amount,2*item.unitPrice);
  assert.equal(updateCartQuantity(next,item.service.id,item.selectedDuration,1000)[0].quantity,99);
  assert.equal(updateCartQuantity(next,item.service.id,item.selectedDuration,-2).length,0);
});
test('restauration ancienne version: prix falsifiés ignorés et accessoires migrés', () => {
  const s=get('airpods-pro-2-standard');
  const restored=restoreCart(JSON.stringify([{service:{id:s.id,basePrice:1},selectedDuration:'6 mois (-10%)',quantity:2,unitPrice:1,durationMultiplier:0}]),SERVICES_DATA);
  assert.equal(restored[0].unitPrice,s.basePrice);
  assert.equal(restored[0].selectedDuration,'1 article');
  assert.deepEqual(restoreCart(serializeCart(restored),SERVICES_DATA),restored);
  assert.equal(JSON.parse(serializeCart(restored))[0].unitPrice,undefined);
});
test('stockage corrompu et entrées invalides', () => {
  for (const raw of ['{','null','{}','[null,3]',JSON.stringify([{serviceId:'absent',selectedDuration:'1 mois',quantity:1},{serviceId:'netflix',selectedDuration:'incorrect',quantity:1},{serviceId:'netflix',selectedDuration:'1 mois',quantity:-1}])]) assert.deepEqual(restoreCart(raw,SERVICES_DATA),[]);
});
test('WhatsApp: numéro unique et encodage', () => {
  const text='Bonjour JC Services, café & +'; const url=new URL(whatsappUrl(text));
  assert.equal(url.hostname,'wa.me'); assert.equal(url.pathname,'/'+BUSINESS.whatsappNumber); assert.equal(url.searchParams.get('text'),text);
});

import {filterCatalogue,normalizeSearch} from '../src/domain/catalogueSearch.ts';
import {brandLabels,vectorBrandKeys} from '../src/config/brandAssets.ts';
test('recherche accent-insensible et mots multiples',()=>{
 assert.equal(normalizeSearch('ÉCOUTEURS'),'ecouteurs');
 assert.equal(filterCatalogue(SERVICES_DATA,'all','airpods pro').length,2);
 assert.ok(filterCatalogue(SERVICES_DATA,'all','securite').some(s=>s.id==='nordvpn'));
});
test('catégorie stricte, tri sans mutation et réinitialisation',()=>{
 const before=SERVICES_DATA.map(s=>s.id);
 assert.equal(filterCatalogue(SERVICES_DATA,'accessories','netflix').length,0);
 assert.equal(filterCatalogue(SERVICES_DATA,'accessories','').length,4);
 const sorted=filterCatalogue(SERVICES_DATA,'all','','price-asc');
 assert.ok(sorted.every((s,i)=>i===0||sorted[i-1].basePrice<=s.basePrice));
 assert.deepEqual(SERVICES_DATA.map(s=>s.id),before);
 assert.equal(filterCatalogue(SERVICES_DATA,'all','').length,26);
});
test('toutes les clés de marque du catalogue ont un libellé explicite',()=>{
 for(const s of SERVICES_DATA)assert.ok(brandLabels[s.iconKey],s.iconKey);
 assert.ok(vectorBrandKeys.includes('claude'));
});

import {prepareOrder} from '../src/domain/checkout.ts';
test('demande de commande avec total, quantité et paiement',()=>{const item=makeCartItem(get('netflix'),undefined,2);const msg=prepareOrder([item],'wave',{name:'Client',phone:'+226 12345678'});assert.ok(msg.includes('Quantité : 2'));assert.ok(msg.includes('Wave Mobile Money'));assert.ok(msg.includes('TOTAL INDICATIF'));assert.ok(msg.includes('avant tout règlement'));assert.ok(msg.includes('Client'));});
test('demande vide ou moyen de paiement inconnu refusé',()=>{assert.equal(prepareOrder([],'wave',{name:'',phone:''}),null);assert.equal(prepareOrder([makeCartItem(get('netflix'))],'invalid',{name:'',phone:''}),null);});
test('coordonnées facultatives, retours ligne neutralisés',()=>{const item=makeCartItem(get('netflix'));const msg=prepareOrder([item],'orange',{name:' A\nB ',phone:''});assert.ok(msg.includes('Nom : A B'));assert.ok(!msg.includes('Contact :'));});


test('les 66 formules donnent leur tarif et leur total dans la demande sans préférence de règlement', () => {
 let checked = 0;
 for (const service of SERVICES_DATA) {
  for (const option of durationOptions(service)) {
   const item = makeCartItem(service, option.label, 2);
   const lines = prepareOrder([item], null).split('\n');
   const unit = unitPriceFor(service, option);
   assert.ok(lines.includes(`1. ${service.name} (${option.label})`));
   assert.ok(lines.includes(`Quantité : 2 × ${formatFCFA(unit)} = ${formatFCFA(2 * unit)}`));
   assert.ok(lines.includes(`TOTAL INDICATIF : ${formatFCFA(2 * unit)}`));
   assert.ok(lines.includes('Règlement à convenir sur WhatsApp.'));
   assert.ok(!lines.some(line => line.startsWith('Moyen de règlement préféré')));
   checked++;
  }
 }
 assert.equal(checked, 66);
});

test('chaque moyen de règlement explicite est repris dans la demande', () => {
 const cart = [makeCartItem(get('spotify'))];
 for (const method of PAYMENT_METHODS) {
  const message = prepareOrder(cart, method.id);
  assert.ok(message.includes('Moyen de règlement préféré : ' + method.name));
  assert.ok(!message.includes('Règlement à convenir'));
 }
});

test('préférence facultative et demande sans instructions de transfert inventées',()=>{const item=makeCartItem(get('netflix'));const text=prepareOrder([item],null,{name:'',phone:''});assert.ok(text.includes('Règlement à convenir sur WhatsApp.'));assert.ok(text.includes('montant exact à régler'));assert.ok(!text.includes('Wave Mobile Money'));assert.ok(text.includes('aucun paiement depuis le site'));});

test('huit préférences uniques, choix facultatif, aucun compte de transfert ni frais inventés',()=>{
 const item=makeCartItem(get('netflix'));assert.deepEqual(PAYMENT_METHODS.map(m=>m.id),['wave','orange','moov','mtn','card','cash','bank','other']);
 assert.equal(new Set(PAYMENT_METHODS.map(m=>m.id)).size,8);
 for(const m of PAYMENT_METHODS){assert.ok(brandLabels[m.iconKey]);assert.equal(m.number,'À confirmer sur WhatsApp');assert.equal(m.fee,'À confirmer');const text=prepareOrder([item],m.id,{name:'',phone:''});assert.ok(text.includes('Moyen de règlement préféré : '+m.name));assert.ok(text.includes('aucun paiement depuis le site'));assert.ok(!text.includes(BUSINESS.whatsappDisplay));}
});
