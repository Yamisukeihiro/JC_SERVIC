import type {Service} from '../../../types/index.ts';
import {durationOptions,regularUnitPriceFor,whatsappOnly,GOOGLE_ONE_ID} from '../../../domain/catalogue.ts';
export type PublicPromotion=NonNullable<Service['promotions']>[number]&{productId:string};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0&&v<=999999999;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function parsePublicPromotions(raw:unknown,services:Service[],now:number):PublicPromotion[]{
 if(!Array.isArray(raw)||raw.length>5000||!Number.isFinite(now))throw Error('Invalid promotions');
 const seen=new Set<string>(),result:PublicPromotion[]=[];
 for(const v of raw){
  if(!obj(v)||typeof v.productId!=='string'||typeof v.duration!=='string'||!integer(v.regularPrice)||!integer(v.price)||v.price>=v.regularPrice||!uuid(v.promotionId)||typeof v.promotionName!=='string'||v.promotionName.length<1||v.promotionName.length>120||typeof v.endsAt!=='string'||!Number.isFinite(Date.parse(v.endsAt)))throw Error('Invalid promotion');
  if(v.productId===GOOGLE_ONE_ID)continue;
  const key=JSON.stringify([v.productId,v.duration]);if(seen.has(key))throw Error('Duplicate promotion');seen.add(key);
  if(Date.parse(v.endsAt)<=now)continue;
  const service=services.find(s=>s.id===v.productId),option=service&&durationOptions(service).find(o=>o.label===v.duration);
  if(!service||!option||regularUnitPriceFor(service,option)!==v.regularPrice||service.availability==='unavailable')throw Error('Promotion/catalogue mismatch');
  result.push({productId:v.productId,duration:v.duration,regularPrice:v.regularPrice,price:v.price,promotionId:v.promotionId,promotionName:v.promotionName,endsAt:new Date(v.endsAt).toISOString()});
 }
 return result;
}
export function applyPublicPromotions(services:Service[],promos:PublicPromotion[],now:number):Service[]{
 return services.map(s=>{const {promotions:_,...regular}=s;const active=whatsappOnly(s)?[]:promos.filter(p=>p.productId===s.id&&Date.parse(p.endsAt)>now).map(({productId:__,...p})=>p);return active.length?{...regular,promotions:active}:regular});
}
export function nextPromotionExpiry(services:Service[]):number|null{
 const ends=services.flatMap(s=>(s.promotions??[]).map(p=>Date.parse(p.endsAt)));
 return ends.length?Math.min(...ends):null;
}
