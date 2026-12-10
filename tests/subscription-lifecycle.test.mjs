import {test} from 'node:test';
import assert from 'node:assert/strict';
import {operationalStatus,isServiceActive,paymentStatus} from '../src/projects/subscriptions/domain/subscriptionLifecycle.ts';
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
