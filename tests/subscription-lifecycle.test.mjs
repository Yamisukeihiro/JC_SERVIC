import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationalStatus,isServiceActive,paymentStatus,expiryCaption,subscriptionFollowUp} from '../src/projects/subscriptions/domain/subscriptionLifecycle.ts';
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
