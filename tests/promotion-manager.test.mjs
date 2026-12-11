import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSavedPromotion,parsePromotionList,toUtcInput,fromUtcInput,promotionTargetKey} from '../src/projects/catalogue/domain/promotionManager.ts';
const row={id:'00000000-0000-0000-0000-000000000001',name:'Promotion',enabled:true,version:1,startsAt:'2026-12-11T12:00:00+00:00',endsAt:'2026-12-18T12:00:00+00:00',discount:{kind:'percent',value:20},targets:[{productId:'netflix',duration:'1 mois'}]};
test('normalise les dates Postgres et conserve le numéro de version',()=>{const p=parseSavedPromotion(row);assert.equal(p.startsAt,'2026-12-11T12:00:00.000Z');assert.equal(p.version,1);assert.equal(promotionTargetKey(p.targets[0]),'["netflix","1 mois"]')});
test('refuse les réponses inattendues et les doublons',()=>{for(const p of [{...row,version:0},{...row,id:'bad'},{...row,discount:{kind:'percent',value:100}},{...row,targets:[]},{...row,endsAt:'invalid'}])assert.throws(()=>parseSavedPromotion(p));assert.throws(()=>parsePromotionList([row,row]));assert.deepEqual(parsePromotionList([]),[])});
test('heure locale Ouagadougou explicite, indépendante du fuseau du navigateur',()=>{assert.equal(fromUtcInput('2026-12-11T12:30'),'2026-12-11T12:30:00.000Z');assert.equal(toUtcInput('2026-12-11T12:30:00.000Z'),'2026-12-11T12:30');assert.equal(fromUtcInput('2026-02-30T12:30'),'');assert.equal(fromUtcInput(''),'')});
