import {SERVICES_DATA} from '../../../data/services.ts';
import {durationOptions,unitPriceFor} from '../../../domain/catalogue.ts';
import {COMMERCIAL_REVIEWS} from '../../../domain/commercialReview.ts';
import {releaseReadiness} from '../../../domain/releaseReadiness.ts';
import {candidateReport,parseCandidate,type Candidate} from './catalogueCandidate.ts';

type Row={productId:string;duration:string;current:number;proposed:number};
export type CatalogueTransfer={schema:'jc-catalogue-transfer-v1';candidateId:string;currency:'XOF';rows:Row[]};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const price=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=1&&x<=2147483647;
const key=(id:string,duration:string)=>JSON.stringify([id,duration]);

// A transfer is an untrusted review input, never a release authorization.
export function reviewCatalogueTransfer(input:unknown){
 if(!object(input)||input.schema!=='jc-catalogue-transfer-v1'||input.currency!=='XOF'||!uuid(input.candidateId)||!Array.isArray(input.rows))throw Error('Format de transfert invalide');
 const expected=SERVICES_DATA.flatMap(s=>durationOptions(s).map(o=>({s,o})));
 if(input.rows.length!==expected.length)throw Error('Couverture tarifaire incomplète');
 const byKey=new Map<string,Row>();
 for(const row of input.rows){
  if(!object(row)||typeof row.productId!=='string'||typeof row.duration!=='string'||!price(row.current)||!price(row.proposed))throw Error('Tarif invalide');
  const k=key(row.productId,row.duration);if(byKey.has(k))throw Error('Formule dupliquée');
  byKey.set(k,{productId:row.productId,duration:row.duration,current:row.current,proposed:row.proposed});
 }
 const rows=expected.map(({s,o})=>{
  const row=byKey.get(key(s.id,o.label));
  if(!row||row.current!==unitPriceFor(s,o))throw Error('Catalogue de départ différent : '+s.id+' / '+o.label);
  const base=byKey.get(key(s.id,durationOptions(s)[0].label));
  if(!base||row.proposed!==Math.round(base.proposed*o.multiplier))throw Error('Remise proposée incohérente : '+s.id+' / '+o.label);
  return row;
 });
 const changes=rows.filter(row=>row.current!==row.proposed);
 if(!changes.length)throw Error('Aucun changement proposé');
 const baseChanges=SERVICES_DATA.flatMap(s=>{
  const row=byKey.get(key(s.id,durationOptions(s)[0].label))!;
  return row.current===row.proposed?[]:[{productId:s.id,name:s.name,current:row.current,proposed:row.proposed}];
 });
 const changed=new Set(baseChanges.map(r=>r.productId));
 const packReviews=Object.entries(COMMERCIAL_REVIEWS).filter(([id,r])=>r.kind==='bundle'&&(changed.has(id)||r.dependencies?.some(dep=>changed.has(dep)))).map(([id])=>id);
 const launchBlockers=releaseReadiness(SERVICES_DATA.map(s=>s.id)).blockers;
 const manifest:CatalogueTransfer={schema:'jc-catalogue-transfer-v1',candidateId:input.candidateId,currency:'XOF',rows};
 return {manifest,changes,baseChanges,packReviews,launchBlockers};
}

export function buildCatalogueTransfer(candidateId:string,candidate:Candidate){
 const parsed=parseCandidate(candidate);
 if(!uuid(candidateId)||!candidateReport(parsed).canFreeze)throw Error('Version candidate non concordante');
 const rows=parsed.prices.map(p=>({productId:p.product_id,duration:p.duration,current:p.live_price,proposed:p.candidate_price}));
 return reviewCatalogueTransfer({schema:'jc-catalogue-transfer-v1',candidateId,currency:'XOF',rows});
}
