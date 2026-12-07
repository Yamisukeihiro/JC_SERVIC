import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDraftHistory,parseProposedPrice} from '../src/manager/priceDraft.ts';
const revision={revision:1,basePrice:3000,proposedPrice:3500,reason:'Test CI',createdAt:'2026-12-07T21:30:00Z'};
test('prix proposés entiers positifs en FCFA, sans notation ambiguë',()=>{assert.equal(parseProposedPrice('3500'),3500);for(const s of ['0','-1','1.5','1e3',' 3500','2147483648',''])assert.equal(parseProposedPrice(s),null)});
test('historique valide et abandon',()=>{const h=parseDraftHistory({activePrice:3000,active:true,history:[{...revision,revision:2,proposedPrice:null},revision]});assert.equal(h.activePrice,3000);assert.equal(h.history[0].proposedPrice,null)});
test('historique incomplet ou incohérent rejeté',()=>{for(const history of [[{...revision,revision:2}],[revision,revision],[{...revision,basePrice:0}],[{...revision,proposedPrice:-1}],[{...revision,createdAt:'invalid'}]])assert.throws(()=>parseDraftHistory({activePrice:3000,active:true,history}));assert.throws(()=>parseDraftHistory({activePrice:0,active:true,history:[]}))});
