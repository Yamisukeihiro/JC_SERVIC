import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationalStatus,isServiceActive,paymentStatus,expiryCaption,subscriptionFollowUp} from '../src/projects/subscriptions/domain/subscriptionLifecycle.ts';
import { buildDailyFollowUpQueue } from '../src/projects/subscriptions/domain/dailyFollowUps.ts';
import { buildMonthlyRenewalsCalendar } from '../src/projects/subscriptions/domain/renewalsCalendar.ts';
import { buildSharedAccountsSummary } from '../src/projects/subscriptions/domain/sharedAccounts.ts';
import { readTrackingRows } from '../src/projects/subscriptions/domain/subscriptionTracking.ts';

const today='2026-12-10';
const period=(startsOn,endsOn,activation='activated')=>({startsOn,endsOn,activation});
test('exclusive boundary and due soon still valid',()=>{
 assert.equal(operationalStatus('open',[period('2026-11-09','2026-12-09')],today),'expired');
 assert.equal(operationalStatus('open',[period('2026-11-10',today)],today),'expired');
 assert.equal(operationalStatus('open',[period('2026-11-11','2026-12-11')],today),'due_soon');
 assert.equal(isServiceActive('due_soon'),true);
 assert.equal(operationalStatus('open',[period(today,'2027-01-10')],today),'active');
});
test('activation is explicit and independent of finance',()=>{
 assert.equal(operationalStatus('open',[period(today,'2027-01-10','pending')],today),'pending_activation');
 assert.equal(paymentStatus(null,null),'unknown');
 assert.equal(paymentStatus(3000,3000),'paid');
 assert.equal(paymentStatus(3000,1000),'partial');
 assert.equal(paymentStatus(3000,0),'unpaid');
 assert.equal(paymentStatus(3000,3000,'refunded'),'refunded');
 assert.throws(()=>paymentStatus(3000,4000));
});
test('future, suspension, archive, and renewal history',()=>{
 assert.equal(operationalStatus('open',[period('2026-12-11','2027-01-11')],today),'planned');
 const previous=period('2026-11-10',today),next=period(today,'2027-01-10');
 assert.equal(operationalStatus('open',[previous,next],today),'active');
 assert.equal(operationalStatus('suspended',[next],today),'suspended');
 assert.equal(operationalStatus('archived',[next],today),'archived');
 assert.throws(()=>operationalStatus('open',[next,next],today));
 assert.throws(()=>operationalStatus('open',[period('2026-02-30','2026-03-10')],today));
});

test('Échéances selon la date UTC du serveur, fin exclue', () => {
  assert.equal(expiryCaption('2027-01-01', '2026-12-31'), 'Expire demain');
  assert.equal(expiryCaption('2028-03-01', '2028-02-28'), 'Expire dans 2 jours');
  assert.equal(expiryCaption('2026-12-17', today), 'Expire dans 7 jours');
  assert.equal(expiryCaption(today, today), 'Expiré aujourd’hui');
  assert.equal(expiryCaption('2026-12-09', today), 'Expiré hier');
  assert.equal(expiryCaption('2026-12-07', today), 'Expiré il y a 3 jours');
  assert.equal(expiryCaption('2026-02-30', today), '');
  assert.equal(expiryCaption(null, today), '');
});

test('Les relances portent sur la dernière période activée, sans anticiper une suite', () => {
  const current = {
    state: 'open', status: 'due_soon', period_id: 'one', ends_on: '2026-12-11',
    latest_period_id: 'one', latest_ends_on: '2026-12-11', latest_activation_state: 'activated',
  };
  const check = (changes) => subscriptionFollowUp({...current, ...changes}, today);
  assert.equal(check({}).canRemind, true);
  assert.equal(check({status: 'expired', ends_on: today, latest_ends_on: today}).canRemind, true);
  for (const status of ['planned', 'pending_activation', 'cancelled', 'archived', 'suspended']) {
    assert.equal(check({status}).canRemind, false);
    assert.equal(check({status}).caption, '');
  }
  for (const state of ['pending', 'activated', 'cancelled']) {
    const later = check({latest_period_id:'two', latest_ends_on:'2027-01-11', latest_activation_state:state});
    assert.equal(later.canRemind, false);
    assert.equal(later.laterPeriod, state !== 'cancelled');
  }
  assert.equal(check({latest_period_id:null}).canRemind, false);
});

const upcoming = {
  id: 's', customer_id: 'c', customer_name: 'Client test', phone: '', assigned_email: 'Test@example.invalid',
  historical_label: 'Netflix — 1 mois', product_id: 'netflix', displayed_formula_label: '1 mois',
  period_id: 'p1', starts_on: '2026-11-13', ends_on: '2026-12-13', activation_state: 'activated',
  state: 'open', status: 'due_soon', catalogue_price: 3000, latest_period_id: 'p1',
  latest_ends_on: '2026-12-13', latest_activation_state: 'activated',
};
const renewed = {
  ...upcoming, latest_period_id: 'p2', latest_starts_on: '2026-12-13', latest_ends_on: '2027-03-13',
  formula_label: '3 mois', latest_catalogue_price: 8500,
};
test('V6 — le calendrier et les relances suivent la prochaine période, même avant activation', () => {
  for (const activation of ['pending','activated']) {
    const row = { ...renewed, latest_activation_state: activation };
    assert.equal(buildDailyFollowUpQueue([row],today).items.length,0);
    const old = buildMonthlyRenewalsCalendar([row],2026,12,[],[],today);
    assert.equal(old.next7DaysCount,0);
    assert.equal(old.monthCount,0);
    assert.equal(old.monthRenewalValueXof,0);
    const next = buildMonthlyRenewalsCalendar([row],2027,3,[],[],today);
    assert.equal(next.monthCount,1);
    assert.equal(next.monthRenewalValueXof,8500);
    const item = next.byDate.get('2027-03-13')[0];
    assert.equal(item.status,activation === 'pending' ? 'pending_activation' : 'planned');
    assert.equal(item.serviceLabel,'Netflix (3 mois)');
    const [group] = buildSharedAccountsSummary([row]).groups;
    assert.equal(group.dueSoonCount,0);
    assert.equal(group.nextExpiry,'2027-03-13');
  }
});

test('V6 — échéance réelle, suite annulée et activation manquée', () => {
  for (const row of [upcoming,{...renewed,latest_activation_state:'cancelled'}]) {
    const queue = buildDailyFollowUpQueue([row],today);
    assert.equal(queue.priorityCount,1);
    assert.equal(queue.items[0].periodId,'p1');
    const current = buildMonthlyRenewalsCalendar([row],2026,12,[],[],today);
    assert.equal(current.next7DaysCount,1);
    assert.equal(current.byDate.get('2026-12-13')[0].serviceLabel,'Netflix (1 mois)');
  }
  const missed = { ...upcoming, status:'expired', activation_state:'pending', ends_on:today };
  assert.equal(buildDailyFollowUpQueue([missed],today).priorityCount,0);
});

test('V6 — même adresse, deux services et deux durées sans cumul erroné', () => {
  const spotify = {...upcoming,id:'b',product_id:'spotify',historical_label:'Spotify — 1 mois'};
  const netflix = {...upcoming,id:'c',displayed_formula_label:'3 mois',historical_label:'Netflix — 3 mois'};
  const {groups} = buildSharedAccountsSummary([{...upcoming,capacity:2},spotify,netflix]);
  assert.equal(groups.length,2);
  assert.equal(groups[0].serviceFamily,'Netflix');
  assert.equal(groups[0].capacity,2);
  assert.equal(groups[0].occupiedCount,2);
  assert.equal(groups[1].serviceFamily,'Spotify');
  assert.equal(groups[1].capacity,6);
});

test('V6 — pagination complète et rejet des lectures partielles ou incohérentes',async () => {
  const fake = second => ({ rpc: async (name,params) => {
    assert.equal(name,'jc_subscription_tracking_v2');
    assert.equal(params.p_view,'accounts');
    const page = {today,count:2,rows:[{id:'a'}]};
    return {data:params.p_offset===0 ? page : {...page,...second}};
  }});
  const result = await readTrackingRows(fake({rows:[{id:'b'}]}),'accounts');
  assert.equal(result.rows.length,2);
  for (const next of [{rows:[]},{rows:[{id:'a'}]},{today:'2026-12-11'},{count:3}]) {
    await assert.rejects(readTrackingRows(fake(next),'accounts'));
  }
});
