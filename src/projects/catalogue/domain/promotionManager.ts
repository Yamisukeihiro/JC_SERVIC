import {validatePromotion,type Promotion,type PromotionTarget} from './promotions.ts';
export type SavedPromotion=Promotion&{version:number};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const utc=(v:unknown):string=>{if(typeof v!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Date invalide');return new Date(v).toISOString()};
export function parseSavedPromotion(v:unknown):SavedPromotion{
 if(!object(v)||!uuid(v.id)||typeof v.name!=='string'||typeof v.enabled!=='boolean'||typeof v.version!=='number'||!Number.isSafeInteger(v.version)||v.version<1||!object(v.discount)||!['percent','fixed'].includes(String(v.discount.kind))||typeof v.discount.value!=='number'||!Array.isArray(v.targets))throw Error('Promotion invalide');
 const targets:PromotionTarget[]=v.targets.map(t=>{if(!object(t)||typeof t.productId!=='string'||typeof t.duration!=='string')throw Error('Cible invalide');return {productId:t.productId,duration:t.duration}});
 const p:SavedPromotion={id:v.id,name:v.name,enabled:v.enabled,version:v.version,startsAt:utc(v.startsAt),endsAt:utc(v.endsAt),discount:{kind:v.discount.kind as 'percent'|'fixed',value:v.discount.value},targets};
 if(validatePromotion(p).length)throw Error('Promotion invalide');
 return p;
}
export function parsePromotionList(v:unknown):SavedPromotion[]{if(!Array.isArray(v)||v.length>500)throw Error('Liste invalide');const rows=v.map(parseSavedPromotion);if(new Set(rows.map(p=>p.id)).size!==rows.length)throw Error('Doublons');return rows}
export function toUtcInput(v:string):string{const d=new Date(v);if(!Number.isFinite(d.getTime()))return '';return d.toISOString().slice(0,16)}
export function fromUtcInput(v:string):string{if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v))return '';const d=new Date(v+':00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,16)===v?d.toISOString():''}
export const promotionTargetKey=(t:PromotionTarget)=>JSON.stringify([t.productId,t.duration]);
