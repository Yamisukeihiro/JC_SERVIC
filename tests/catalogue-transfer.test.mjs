import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SERVICES_DATA} from '../src/data/services.ts';
import {durationOptions,unitPriceFor} from '../src/domain/catalogue.ts';
import {buildCatalogueTransfer,reviewCatalogueTransfer} from '../src/manager/catalogueTransfer.ts';
const id='00000000-0000-4000-8000-000000000001';
const months={'1 mois':1,'3 mois (-5%)':3,'6 mois (-10%)':6,'1 an (365 jours)':12,'2 ans (Remise)':24};
function fixture(change=true){
 return {parentId:null,products:SERVICES_DATA.map(s=>({id:s.id,name:s.name,category:s.category,base_duration:s.duration,base_price:s.basePrice,active:true,availability:'unknown'})),prices:SERVICES_DATA.flatMap(s=>durationOptions(s).map(o=>({product_id:s.id,duration:o.label,months:months[o.label]??null,active:true,live_price:unitPriceFor(s,o),candidate_price:change&&s.id==='netflix'?Math.round(3500*o.multiplier):unitPriceFor(s,o),revision:change&&s.id==='netflix'?1:0,conflict:false})))};
}
test('export complet, lecture seule et dépendances des packs',()=>{
 const c=fixture(), before=JSON.stringify(c), r=buildCatalogueTransfer(id,c);
 assert.equal(r.manifest.rows.length,66);assert.equal(r.changes.length,3);assert.equal(r.baseChanges.length,1);
 assert.ok(r.packReviews.includes('pack-cinema'));assert.ok(r.launchBlockers.length>0);
 assert.equal(JSON.stringify(c),before);
 assert.deepEqual(Object.keys(r.manifest.rows[0]).sort(),['current','duration','productId','proposed']);
 assert.deepEqual(reviewCatalogueTransfer(JSON.parse(JSON.stringify(r.manifest))),r);
});
test('rejette la version sans changement, identifiant invalide et brouillon périmé',()=>{
 assert.throws(()=>buildCatalogueTransfer(id,fixture(false)));
 assert.throws(()=>buildCatalogueTransfer('invalid',fixture()));
 const c=fixture();c.prices[0].conflict=true;assert.throws(()=>buildCatalogueTransfer(id,c));
});
test('rejette couverture, doublons, prix de départ périmé, remise fausse et valeurs hors limites',()=>{
 const m=buildCatalogueTransfer(id,fixture()).manifest;
 for(const mutate of [x=>x.rows.pop(),x=>x.rows[1]={...x.rows[0]},x=>x.rows[0].current+=1,x=>x.rows[0].proposed+=1,x=>x.rows[0].proposed=2147483648,x=>x.rows[0].duration='inconnue',x=>x.currency='USD']){
  const x=structuredClone(m);mutate(x);assert.throws(()=>reviewCatalogueTransfer(x));
 }
});
