import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cataloguePayload,createPublicCatalogue,verifyPublicCatalogue,catalogueDigest} from '../src/domain/publicCatalogue.ts';
test('instantané public déterministe, complet, sans données privées',async()=>{
 const a=await createPublicCatalogue(),b=await createPublicCatalogue();
 assert.deepEqual(a,b);assert.equal(a.payload.products.length,26);
 assert.equal(a.payload.products.reduce((n,p)=>n+p.prices.length,0),63);
 assert.deepEqual(a.payload.products.find(p=>p.id==='google-one-400'),{id:'google-one-400',name:'Google One',category:'storage',channel:'whatsapp',prices:[]});
 assert.equal(a.version,createHash('sha256').update(JSON.stringify(cataloguePayload())).digest('hex'));
 assert.deepEqual(Object.keys(a.payload.products[0]),['id','name','category','baseDuration','basePrice','prices']);
 assert.deepEqual(await verifyPublicCatalogue(JSON.parse(JSON.stringify(a))),a);
});
test('refuse fichier absent, hash incorrect, prix falsifié même avec hash recalculé, doublon et champs privés',async()=>{
 const a=await createPublicCatalogue();
 await assert.rejects(()=>verifyPublicCatalogue(null));
 for(const mutate of [v=>v.payload.products[0].basePrice+=1,v=>v.payload.products.pop(),v=>v.payload.products.push(v.payload.products[0]),v=>v.payload.products[0].actor='private',v=>v.payload.currency='USD']){
  const b=structuredClone(a);mutate(b);b.version=await catalogueDigest(b.payload);
  await assert.rejects(()=>verifyPublicCatalogue(b));
 }
 await assert.rejects(()=>verifyPublicCatalogue({...a,version:'0'.repeat(64)}));
});
