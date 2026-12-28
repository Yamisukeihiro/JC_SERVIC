import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSharedAccountsSummary,
  defaultCapacityForService,
  extractAccountServiceFamily,
  intersectsGap,
} from '../src/projects/subscriptions/domain/sharedAccounts.ts';
import {
  computeCampaignImpact,
  computePromotionsImpactOverview,
} from '../src/projects/catalogue/domain/promotionImpact.ts';

test('sharedAccounts groups active subscriptions by assigned email and detects capacity health', () => {
  assert.equal(extractAccountServiceFamily('Netflix — 1 mois (1 écran)'), 'Netflix');
  assert.equal(defaultCapacityForService('Netflix'), 5);
  assert.equal(defaultCapacityForService('Spotify Famille'), 6);
  assert.equal(defaultCapacityForService('Disney+'), 4);

  const rows = [
    // 5 active/due_soon on Netflix account A -> full (5/5), and with override 4 -> overloaded
    { id: '1', customer_id: 'c1', customer_name: 'Alice', phone: '+22670000001', status: 'active', historical_label: 'Netflix — 1 mois', ends_on: '2026-05-10', assigned_email: 'Net1@JC.bf' },
    { id: '2', customer_id: 'c2', customer_name: 'Bob', phone: '+22670000002', status: 'due_soon', historical_label: 'Netflix — 1 mois', ends_on: '2026-04-28', assigned_email: 'net1@jc.bf ' },
    { id: '3', customer_id: 'c3', customer_name: 'Claire', phone: '+22670000003', status: 'active', historical_label: 'Netflix — 3 mois', ends_on: '2026-07-01', assigned_email: 'net1@jc.bf' },
    { id: '4', customer_id: 'c4', customer_name: 'David', phone: '+22670000004', status: 'active', historical_label: 'Netflix — 1 mois', ends_on: '2026-05-12', assigned_email: 'net1@jc.bf' },
    { id: '5', customer_id: 'c5', customer_name: 'Emma', phone: '+22670000005', status: 'active', historical_label: 'Netflix — 1 mois', ends_on: '2026-05-15', assigned_email: 'net1@jc.bf' },
    // 2 active on Spotify account B -> available (2/6)
    { id: '6', customer_id: 'c6', customer_name: 'Fanta', phone: '+22670000006', status: 'active', historical_label: 'Spotify — 1 mois', ends_on: '2026-05-20', assigned_email: 'spot1@jc.bf' },
    { id: '7', customer_id: 'c7', customer_name: 'Gilles', phone: '+22670000007', status: 'active', historical_label: 'Spotify — 1 mois', ends_on: '2026-05-22', assigned_email: 'spot1@jc.bf' },
    // Active without email -> tracked in unassignedActive
    { id: '8', customer_id: 'c8', customer_name: 'Hawa', phone: '+22670000008', status: 'active', historical_label: 'Canva Pro — 1 an', ends_on: '2027-01-01', assigned_email: '' },
    // Expired or cancelled -> ignored from active occupancy
    { id: '9', customer_id: 'c9', customer_name: 'Ibrahim', phone: '+22670000009', status: 'expired', historical_label: 'Netflix — 1 mois', ends_on: '2026-02-01', assigned_email: 'net1@jc.bf' },
    { id: '10', customer_id: 'c10', customer_name: 'Jules', phone: '+22670000010', status: 'cancelled', historical_label: 'Netflix — 1 mois', ends_on: '2026-05-01', assigned_email: 'net1@jc.bf' },
  ];

  const summary = buildSharedAccountsSummary(rows);
  assert.equal(summary.totalAccounts, 2);
  assert.equal(summary.totalOccupiedSeats, 7);
  assert.equal(summary.fullAccounts, 1);
  assert.equal(summary.overloadedAccounts, 0);
  assert.equal(summary.availableAccounts, 1);
  assert.equal(summary.unassignedActiveCount, 1);
  assert.equal(summary.unassignedActive[0].id, '8');

  // Full account sorted before available account
  assert.equal(summary.groups[0].email, 'net1@jc.bf');
  assert.equal(summary.groups[0].health, 'full');
  assert.equal(summary.groups[0].dueSoonCount, 1);
  assert.equal(summary.groups[0].nextExpiry, '2026-04-28');
  assert.equal(summary.groups[1].email, 'spot1@jc.bf');
  assert.equal(summary.groups[1].availableSeats, 4);

  // Applying a custom lower capacity marks the account overloaded
  const withOverride = buildSharedAccountsSummary(rows, { [summary.groups[0].key]: 4 });
  assert.equal(withOverride.overloadedAccounts, 1);
  assert.equal(withOverride.groups[0].health, 'overloaded');
  assert.equal(withOverride.groups[0].availableSeats, 0);
});

test('promotionImpact calculates targeted subscriptions, promo value, discount given, and best campaign', () => {
  const products = [
    { id: 'netflix', name: 'Netflix' },
    { id: 'chatgpt', name: 'ChatGPT Plus' },
    { id: 'spotify', name: 'Spotify' },
  ];
  const prices = [
    { product_id: 'netflix', duration: '1 mois', unit_price: 2500 },
    { product_id: 'chatgpt', duration: '1 mois', unit_price: 5000 },
    { product_id: 'spotify', duration: '1 mois', unit_price: 1500 },
  ];

  const campaigns = [
    {
      id: 'promo-1',
      name: 'Flash Streaming',
      enabled: true,
      startsAt: '2026-03-01T00:00:00.000Z',
      endsAt: '2026-03-10T23:59:59.000Z',
      discount: { kind: 'fixed', value: 500 },
      targets: [{ productId: 'netflix', duration: '1 mois' }],
    },
    {
      id: 'promo-2',
      name: 'Semaine IA',
      enabled: true,
      startsAt: '2026-03-05T00:00:00.000Z',
      endsAt: '2026-03-15T23:59:59.000Z',
      discount: { kind: 'percent', value: 20 },
      targets: [{ productId: 'chatgpt', duration: '1 mois' }],
    },
  ];

  const subscriptions = [
    // Matches promo-1 by product_id (2500 -> 2000)
    { id: 's1', customer_id: 'c1', status: 'active', historical_label: 'Netflix — 1 mois', product_id: 'netflix', starts_on: '2026-03-02', catalogue_price: 2500 },
    // Matches promo-1 by historical_label fallback (2500 -> 2000)
    { id: 's2', customer_id: 'c2', status: 'active', historical_label: 'Netflix — 1 mois', product_id: null, starts_on: '2026-03-08', catalogue_price: null },
    // Matches promo-2 (5000 - 20% = 4000)
    { id: 's3', customer_id: 'c2', status: 'active', historical_label: 'ChatGPT Plus — 1 mois', product_id: 'chatgpt', starts_on: '2026-03-09', catalogue_price: 5000 },
    // In period of promo-1/2, but untargeted service (Spotify) -> counts in totalPeriodSubscriptions only
    { id: 's4', customer_id: 'c3', status: 'active', historical_label: 'Spotify — 1 mois', product_id: 'spotify', starts_on: '2026-03-06', catalogue_price: 1500 },
    // Outside date range -> ignored
    { id: 's5', customer_id: 'c4', status: 'active', historical_label: 'Netflix — 1 mois', product_id: 'netflix', starts_on: '2026-02-20', catalogue_price: 2500 },
    // Cancelled -> ignored
    { id: 's6', customer_id: 'c5', status: 'cancelled', historical_label: 'Netflix — 1 mois', product_id: 'netflix', starts_on: '2026-03-03', catalogue_price: 2500 },
  ];

  const impact1 = computeCampaignImpact(campaigns[0], subscriptions, products, prices);
  assert.equal(impact1.targetedSubscriptions, 2);
  assert.equal(impact1.totalPeriodSubscriptions, 4); // s1, s2, s3, s4
  assert.equal(impact1.uniqueCustomers, 2);
  assert.equal(impact1.regularCatalogueValue, 5000);
  assert.equal(impact1.estimatedPromoValue, 4000);
  assert.equal(impact1.estimatedDiscountGiven, 1000);
  assert.equal(impact1.durationDays, 10);

  const overview = computePromotionsImpactOverview(
    campaigns,
    subscriptions,
    products,
    prices,
    Date.parse('2026-03-07T12:00:00.000Z')
  );
  assert.equal(overview.activeCampaigns, 2);
  assert.equal(overview.totalCampaigns, 2);
  assert.equal(overview.totalTargetedSubscriptions, 3);
  assert.equal(overview.totalUniqueCustomers, 2); // c1 & c2 deduplicated
  assert.equal(overview.totalEstimatedPromoValue, 8000); // 4000 + 4000
  assert.equal(overview.totalEstimatedDiscountGiven, 2000); // 1000 + 1000
  assert.equal(overview.bestCampaign?.campaignId, 'promo-1'); // tie on 4000 FCFA, wins on 2 vs 1 subscriptions
});

const accountSeat = {
  id:'1',customer_id:'one',customer_name:'Test',phone:'',historical_label:'Compte — 1 mois',
  assigned_email:'groupe@example.invalid',state:'open',status:'active',capacity:4,
  period_id:'current',activation_state:'activated',ends_on:'2027-01-10',
};
const day = '2027-01-01';
const accounts = rows => buildSharedAccountsSummary(rows,{},day);

test('V6.2 — places occupées, réservées et libres, sans doubler les renouvellements',()=>{
  const renewed={...accountSeat,status:'due_soon',ends_on:'2027-01-04',
    latest_period_id:'next',latest_ends_on:'2027-02-04',latest_activation_state:'pending'};
  const rows=[renewed,{...accountSeat,id:'p',status:'planned'},
    {...accountSeat,id:'w',status:'pending_activation',activation_state:'pending'},
    {...accountSeat,id:'x',state:'suspended'},{...accountSeat,id:'y',state:'archived'},
    {...accountSeat,id:'z',status:'expired'},{...accountSeat,id:'c',activation_state:'cancelled'}];
  const s=accounts(rows),g=s.groups[0];
  assert.deepEqual([s.totalOccupiedSeats,s.totalReservedSeats,s.totalAvailableSeats],[1,2,1]);
  assert.equal(g.dueSoonCount,0);
  assert.equal(g.occupancyPercent,75);
  assert.equal(g.members.find(m=>m.id==='1').status,'due_soon');
  assert.equal(g.nextExpiry,'2027-01-10');
  const overload=accounts(rows.map(r=>({...r,capacity:2}))).groups[0];
  assert.equal(overload.health,'overloaded');
  assert.equal(overload.availableSeats,0);
  assert.equal(overload.needsAttention,true);
});

test('V6.2 — la fin exclusive du fournisseur couvre la même date, une prolongation peut la dépasser',()=>{
  const row={...accountSeat,supplier_expires_on:accountSeat.ends_on};
  assert.equal(accounts([row]).groups[0].uncoveredCount,0);
  const next={...row,latest_ends_on:'2027-02-10',latest_period_id:'next',latest_activation_state:'pending'};
  assert.equal(accounts([next]).groups[0].uncoveredCount,1);
  assert.equal(accounts([next]).attentionCount,1);
  assert.equal(accounts([{...next,latest_activation_state:'cancelled'}]).attentionCount,0);
  assert.equal(accounts([{...next,supplier_expires_on:null}]).groups[0].validity,'unknown');
  const planned={...row,status:'planned',id:'p',ends_on:'2027-03-06'};
  assert.equal(accounts([row,planned]).groups[0].uncoveredCount,1);
});

test('V6.2 — validité à sept jours et compte expiré exclus des erreurs de disponibilité',()=>{
  const near=accounts([{...accountSeat,ends_on:'2027-01-06',supplier_expires_on:'2027-01-08'}]);
  assert.equal(near.groups[0].validity,'soon');
  assert.equal(near.attentionCount,1);
  assert.equal(near.groups[0].uncoveredCount,0);
  const expired=accounts([{...accountSeat,supplier_expires_on:day}]);
  assert.equal(expired.groups[0].health,'expired');
  assert.equal(expired.availableAccounts,0);
  assert.equal(expired.totalAvailableSeats,0);
  assert.equal(expired.totalOccupiedSeats,1);
  assert.equal(expired.groups[0].uncoveredCount,1);
  const missing=accounts([{...accountSeat,status:'planned',assigned_email:''}]);
  assert.equal(missing.totalAccounts,0);
  assert.equal(missing.unassigned.length,1);
  assert.equal(missing.totalReservedSeats,0);
});

test('Une reprise différée ne rend aucune place disponible pendant la coupure', () => {
  const gaps = [{start:'2027-01-02',end:'2027-01-05'}];
  const row = {id:'one',customer_id:'abc',customer_name:'Test',phone:'',assigned_email:'test@example.invalid',
    historical_label:'Netflix',status:'active',ends_on:'2027-01-18',
    supplier_expires_on:'2027-02-05',supplier_renewed_from:'2027-01-05',supplier_gaps:gaps};
  assert.equal(intersectsGap('2026-12-01','2027-01-02',gaps),false);
  assert.equal(intersectsGap('2027-01-05','2027-01-06',gaps),false);
  assert.equal(intersectsGap('2027-01-03','2027-01-05',gaps),true);
  const group = day => buildSharedAccountsSummary([row],{},day).groups[0];
  assert.equal(group('2027-01-01').needsAttention,true);
  assert.equal(group('2027-01-01').availableSeats,4);
  assert.equal(group('2027-01-02').availableSeats,0);
  assert.equal(group('2027-01-04').interrupted,true);
  assert.equal(group('2027-01-05').availableSeats,4);
  assert.equal(group('2027-01-05').needsAttention,false);
});

test('La corbeille et les périodes annulées libèrent les places, sans double comptage', () => {
  const base={id:'a',customer_id:'b',customer_name:'Test',phone:'',assigned_email:'a@example.invalid',
    historical_label:'Netflix',status:'active',ends_on:'2027-01-12'};
  const s=buildSharedAccountsSummary([base,{...base,state:'trash'},{...base,activation_state:'cancelled'},
    {...base,state:'archived'},{...base, state:'cancelled'}]);
  assert.equal(s.totalOccupiedSeats,1);
  assert.equal(s.totalAvailableSeats,4);
});
