import {SERVICES_DATA} from '../../../data/services.ts';
import {durationOptions,unitPriceFor} from '../../../domain/catalogue.ts';
import {releaseReadiness} from '../../../domain/releaseReadiness.ts';
type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x);
const int=(x:unknown,min=1):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=2147483647;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const months:Record<string,number>={'1 mois':1,'3 mois (-5%)':3,'6 mois (-10%)':6,'1 an (365 jours)':12,'2 ans (Remise)':24};
export type CandidatePrice={product_id:string;duration:string;months:number|null;active:boolean;live_price:number;candidate_price:number;revision:number;conflict:boolean};
export type CandidateProduct={id:string;name:string;category:string;base_duration:string;base_price:number;active:boolean;availability:string};
export type Candidate={products:CandidateProduct[];prices:CandidatePrice[];parentId:string|null};
export function parseCandidate(x:unknown):Candidate{
 if(!obj(x)||!Array.isArray(x.products)||!Array.isArray(x.prices)||(x.parentId!==null&&!uuid(x.parentId)))throw Error('Invalid snapshot');
 if(x.products.length>200||x.prices.length>500)throw Error('Invalid snapshot size');
 const products=x.products.map((p:unknown)=>{
  if(!obj(p)||typeof p.id!=='string'||typeof p.name!=='string'||typeof p.category!=='string'||typeof p.base_duration!=='string'||!int(p.base_price)||typeof p.active!=='boolean'||typeof p.availability!=='string'||!['unknown','available','unavailable'].includes(p.availability))throw Error('Invalid product');
  return p as CandidateProduct;
 });
 const prices=x.prices.map((p:unknown)=>{
  if(!obj(p)||typeof p.product_id!=='string'||typeof p.duration!=='string'||(p.months!==null&&!int(p.months))||typeof p.active!=='boolean'||!int(p.live_price)||!int(p.candidate_price)||!int(p.revision,0)||typeof p.conflict!=='boolean')throw Error('Invalid price');
  return p as CandidatePrice;
 });
 return {products,prices,parentId:x.parentId};
}
export function candidateReport(c:Candidate){
 const problems:string[]=[];const changes=c.prices.filter(p=>p.candidate_price!==p.live_price);
 const productKeys=new Set(c.products.map(p=>p.id));const priceKeys=new Set(c.prices.map(p=>JSON.stringify([p.product_id,p.duration])));
 if(c.products.length!==26||productKeys.size!==26||c.prices.length!==66||priceKeys.size!==66)problems.push('Couverture incomplète ou doublons.');
 for(const s of SERVICES_DATA){
  const p=c.products.find(p=>p.id===s.id);
  if(!p||p.name!==s.name||p.category!==s.category||p.base_duration!==s.duration||p.base_price!==s.basePrice)problems.push(s.id+' : métadonnées actives non concordantes.');
  const options=durationOptions(s);
  const base=c.prices.find(p=>p.product_id===s.id&&p.duration===options[0]?.label);
  for(const o of options){
   const r=c.prices.find(p=>p.product_id===s.id&&p.duration===o.label);
   if(!r||r.live_price!==unitPriceFor(s,o)||r.months!==(months[o.label]??null))problems.push(s.id+' / '+o.label+' : formule active non concordante.');
   else if(r.conflict)problems.push(s.id+' / '+o.label+' : brouillon périmé.');
   else if(base&&r.candidate_price!==Math.round(base.candidate_price*o.multiplier))problems.push(s.id+' / '+o.label+' : remise incohérente avec le tarif de base proposé.');
  }
 }
 const launch=releaseReadiness(SERVICES_DATA.map(s=>s.id));
 return {changes,problems,canFreeze:changes.length>0&&!problems.length,launchBlockers:launch.blockers};
}
export type CandidateHistoryRow={id:string;createdAt:string;reason:string;parentId:string|null;changes:number};
export function parseCandidateHistory(x:unknown):CandidateHistoryRow[]{
 if(!Array.isArray(x)||x.length>30)throw Error('Invalid candidate history');
 return x.map(r=>{if(!obj(r)||!uuid(r.id)||typeof r.createdAt!=='string'||!Number.isFinite(Date.parse(r.createdAt))||typeof r.reason!=='string'||r.reason.trim().length<3||r.reason.length>240||(r.parentId!==null&&!uuid(r.parentId))||!int(r.changes,1))throw Error('Invalid candidate history');return r as CandidateHistoryRow});
}
