import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SERVICES_DATA} from '../src/data/services.ts';
import {durationOptions,unitPriceFor} from '../src/domain/catalogue.ts';
import {parseCandidate,candidateReport,parseCandidateHistory} from '../src/manager/catalogueCandidate.ts';
const months={'1 mois':1,'3 mois (-5%)':3,'6 mois (-10%)':6,'1 an (365 jours)':12,'2 ans (Remise)':24};
function fixture(){return {parentId:null,products:SERVICES_DATA.map(s=>({id:s.id,name:s.name,category:s.category,base_duration:s.duration,base_price:s.basePrice,active:true,availability:'unknown'})),prices:SERVICES_DATA.flatMap(s=>durationOptions(s).map(o=>({product_id:s.id,duration:o.label,months:months[o.label]??null,active:true,live_price:unitPriceFor(s,o),candidate_price:unitPriceFor(s,o),revision:0,conflict:false})))}}
test('version complète sans changements et lancement bloqué',()=>{const r=candidateReport(parseCandidate(fixture()));assert.equal(r.canFreeze,false);assert.equal(r.problems.length,0);assert.equal(r.launchBlockers.length,4)});
test('remises cohérentes obligatoires pour figer une proposition',()=>{const c=fixture();const p=c.prices.filter(p=>p.product_id==='netflix');p[0].candidate_price=3500;assert.equal(candidateReport(c).canFreeze,false);p[1].candidate_price=9975;p[2].candidate_price=18900;const r=candidateReport(c);assert.equal(r.canFreeze,true);assert.equal(r.changes.length,3);assert.equal(r.launchBlockers.length,4)});
test('formules manquantes, doublons, conflit et métadonnées divergentes détectés',()=>{const c=fixture();c.products[0].name='Autre';c.prices[0].conflict=true;c.prices.pop();assert.ok(candidateReport(c).problems.length>=3);assert.throws(()=>parseCandidate({...c,prices:[{...c.prices[0],candidate_price:-1}]}));assert.throws(()=>parseCandidateHistory([{id:'bad'}]))});
