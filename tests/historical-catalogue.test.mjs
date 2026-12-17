import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SERVICES_DATA} from '../src/data/services.ts';
import {durationOptions,unitPriceFor} from '../src/domain/catalogue.ts';
import {parseHistoricalCatalogue,applyHistoricalCatalogue} from '../src/projects/catalogue/domain/historicalCatalogue.ts';
const months={'1 mois':1,'3 mois (-5%)':3,'6 mois (-10%)':6,'1 an (365 jours)':12,'2 ans (Remise)':24};
const fixture=()=>SERVICES_DATA.map(s=>({id:s.id,name:s.name,category:s.category,baseDuration:s.duration,basePrice:s.basePrice,active:true,availability:'available',description:null,logo:null,mime:null,formulas:durationOptions(s).map(o=>({label:o.label,months:months[o.label]??null,price:unitPriceFor(s,o),active:true}))}));
test('historical catalogue covers 26 references and 66 formulas without changing original values',()=>{const rows=parseHistoricalCatalogue(fixture(),SERVICES_DATA),live=applyHistoricalCatalogue(rows,SERVICES_DATA);assert.equal(live.length,26);assert.equal(live.reduce((n,s)=>n+durationOptions(s).length,0),66);for(const s of live){const original=SERVICES_DATA.find(x=>x.id===s.id);assert.equal(s.basePrice,original.basePrice);assert.equal(s.description,original.description);assert.deepEqual(durationOptions(s).map(o=>unitPriceFor(s,o)),durationOptions(original).map(o=>unitPriceFor(original,o)));}});
test('historical override changes current tariff and logo without modifying bundled baseline',()=>{const rows=fixture(),n=rows.find(x=>x.id==='netflix');n.basePrice=3500;n.description='Description de recette actualisée';n.logo='iVBORw0KGgo=';n.mime='image/png';n.formulas.find(x=>x.label==='1 mois').price=3500;n.formulas.find(x=>x.label==='3 mois (-5%)').price=9975;n.formulas.find(x=>x.label==='6 mois (-10%)').price=18900;const live=applyHistoricalCatalogue(parseHistoricalCatalogue(rows,SERVICES_DATA),SERVICES_DATA).find(x=>x.id==='netflix');assert.equal(unitPriceFor(live,durationOptions(live)[1]),9975);assert.equal(live.logoUrl,'data:image/png;base64,iVBORw0KGgo=');assert.equal(SERVICES_DATA.find(x=>x.id==='netflix').basePrice,3000);});
test('reject missing references, unexpected formula, malformed logo',()=>{const rows=fixture();assert.throws(()=>parseHistoricalCatalogue(rows.slice(1),SERVICES_DATA));rows[0].formulas[0].label='unexpected';assert.throws(()=>parseHistoricalCatalogue(rows,SERVICES_DATA));const invalid=fixture();invalid[0].logo='data:image/svg+xml;base64,AAAA';invalid[0].mime='image/svg+xml';assert.throws(()=>parseHistoricalCatalogue(invalid,SERVICES_DATA));});

test('Google One fonctionne avec les catalogues historique, public et privé',()=>{
 const rows=fixture(), old=rows.find(s=>s.id==='google-one-400');
 const read=()=>applyHistoricalCatalogue(parseHistoricalCatalogue(rows,SERVICES_DATA),SERVICES_DATA).find(s=>s.id===old.id);
 assert.equal(read().customFormulas.length,3);
 old.name='Google One 400 Go';old.description='Ancien tarif de stockage 100 Go';
 assert.equal(read().name,'Google One');
 assert.doesNotMatch(read().description,/Go\b/);
 rows[rows.indexOf(old)]={id:old.id,category:'storage',name:'Google One',channel:'whatsapp',active:true,availability:'available',prices:[]};
 assert.equal(read().name,'Google One');
 rows.find(s=>s.id===old.id).active=false;
 assert.equal(read(),undefined);
});
