import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SERVICES_DATA} from '../src/data/services.ts';
import {durationOptions,unitPriceFor} from '../src/domain/catalogue.ts';
import {prepareCatalogueRelease,applyPricePatch,sha256} from '../scripts/catalogue-release-plan.mjs';
const source=readFileSync(new URL('../src/data/services.ts',import.meta.url),'utf8');
function transfer(proposals={netflix:3500,'airpods-4-premium':9000,'cursor-pro':100000}){
 return {schema:'jc-catalogue-transfer-v1',candidateId:'00000000-0000-4000-8000-000000000001',currency:'XOF',rows:SERVICES_DATA.flatMap(s=>durationOptions(s).map(o=>({productId:s.id,duration:o.label,current:unitPriceFor(s,o),proposed:Math.round((proposals[s.id]??s.basePrice)*o.multiplier)})))};
}
test('plan déterministe, 66 formules, modifications ciblées et retour exact malgré longueurs différentes',()=>{
 const p=prepareCatalogueRelease(transfer(),source);
 assert.equal(p.formulaCount,66);assert.equal(p.forward.edits.length,3);assert.equal(p.publication,false);
 assert.ok(p.launchBlockers.length);assert.ok(p.packReviews.includes('pack-cinema'));
 const candidate=applyPricePatch(source,p.forward);
 assert.notEqual(candidate,source);assert.equal(sha256(candidate),p.forward.afterSha256);
 assert.equal(applyPricePatch(candidate,p.rollback),source);
 assert.deepEqual(prepareCatalogueRelease(transfer(),source),p);
 for(const e of p.forward.edits)assert.equal(source.slice(e.offset,e.offset+e.before.length),e.before);
});
test('refuse source modifiée, rejeu, patch falsifié et mauvais ordre de restauration',()=>{
 const p=prepareCatalogueRelease(transfer(),source), candidate=applyPricePatch(source,p.forward);
 assert.throws(()=>applyPricePatch(source+'\n',p.forward));
 assert.throws(()=>applyPricePatch(candidate,p.forward));assert.throws(()=>applyPricePatch(source,p.rollback));
 const tampered=structuredClone(p.forward);tampered.edits[0].after='1';
 assert.throws(()=>applyPricePatch(source,tampered));
 assert.throws(()=>prepareCatalogueRelease(transfer(),source.replace('basePrice: 3000,','basePrice: 3001,')));
});
test('ne crée pas de prix barré trompeur',()=>{
 assert.throws(()=>prepareCatalogueRelease(transfer({netflix:4500}),source),/Prix comparatif/);
});
