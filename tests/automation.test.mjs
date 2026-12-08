import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseQueue,queueFollowup} from '../src/manager/automation.ts';
const id='00000000-0000-4000-8000-000000000001',sub='00000000-0000-4000-8000-000000000002',today='2026-12-08';
const row={id,orderId:id,customerName:'CI',phone:'+22670000000',day:today,total:3000,balance:2000,subscriptionId:null,productName:null,duration:null};
const base={kind:'balance',today,offset:0,count:1,rows:[row]};
test('solde vérifié et message manuel',()=>{const q=parseQueue(base,'balance',0);assert.deepEqual(q,base);const f=queueFollowup('balance',q.rows[0],today);assert.match(f.url,/^https:\/\/wa.me\/22670000000\?text=/);assert.match(decodeURIComponent(f.url),/solde enregistré/);});
test('refuse incohérences et liste tronquée',()=>{for(const x of [{...base,count:2},{...base,rows:[{...row,balance:0}]},{...base,rows:[{...row,balance:4000}]},{...base,rows:[{...row,phone:'bad'}]},{...base,offset:30}])assert.throws(()=>parseQueue(x,'balance',0));});
test('rappel d’échéance sans paiement ni promesse d’activation',()=>{const r={...row,id:sub,subscriptionId:sub,productName:'Netflix',duration:'1 mois',total:null,balance:null,day:'2026-12-10'};const q=parseQueue({...base,kind:'renewal',rows:[r]},'renewal',0);assert.match(decodeURIComponent(queueFollowup('renewal',q.rows[0],today).url),/arrive à échéance/);assert.equal(queueFollowup('renewal',{...r,day:'2027-01-01'},today),null);});
