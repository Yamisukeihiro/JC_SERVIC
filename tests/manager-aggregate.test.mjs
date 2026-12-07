import {test} from 'node:test';import assert from 'node:assert/strict';import {parseAggregate} from '../src/manager/aggregate.ts';
const data={role:'owner',today:'2026-12-07',receivedThisMonth:0,receivedAllTime:0,pendingCount:0,outstandingConfirmed:0,customerCount:0,activeSubscriptions:0,dueWithin7Days:0,expiredCount:0};
test('agrégat réel valide et champs supplémentaires ignorés',()=>assert.deepEqual(parseAggregate({...data,secret:'ignore'}),data));
test('agrégat absent, rôle invalide, montant négatif et incohérence rejetés',()=>{for(const v of [null,{...data,role:'admin'},{...data,today:'2026-02-30'},{...data,receivedThisMonth:-1},{...data,dueWithin7Days:1},{...data,customerCount:'0'}])assert.throws(()=>parseAggregate(v))});
