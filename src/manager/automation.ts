import {whatsappFollowup} from './whatsappFollowup.ts';
export const queueKinds=['pending','balance','delivery','renewal'] as const;
export type QueueKind=typeof queueKinds[number];
export const queueLabels:Record<QueueKind,string>={pending:'À confirmer',balance:'Soldes à recouvrer',delivery:'À livrer',renewal:'Renouvellements'};
export type QueueRow={id:string;orderId:string;customerName:string;phone:string;day:string;total:number|null;balance:number|null;subscriptionId:string|null;productName:string|null;duration:string|null};
export type Queue={kind:QueueKind;today:string;offset:number;count:number;rows:QueueRow[]};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const money=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function parseQueue(v:unknown,kind:QueueKind,offset:number):Queue{
 if(!queueKinds.includes(kind)||!money(offset)||offset%30!==0||!obj(v)||v.kind!==kind||v.offset!==offset||!date(v.today)||!money(v.count)||!Array.isArray(v.rows)||v.rows.length!==Math.min(30,Math.max(0,v.count-offset)))throw Error('File incohérente');
 const ids=new Set<string>();
 const rows=v.rows.map((x:unknown)=>{
  if(!obj(x)||!uuid(x.id)||ids.has(x.id)||!uuid(x.orderId)||typeof x.customerName!=='string'||!x.customerName.trim()||typeof x.phone!=='string'||!/^\+[1-9][0-9]{7,14}$/.test(x.phone)||!date(x.day))throw Error('Tâche invalide');
  ids.add(x.id);
  if(kind==='renewal'){
   const delta=(Date.parse(x.day)-Date.parse(v.today as string))/86400000;
   if(x.subscriptionId!==x.id||x.total!==null||x.balance!==null||typeof x.productName!=='string'||!x.productName||typeof x.duration!=='string'||!x.duration||delta< -30||delta>7)throw Error('Échéance invalide');
  }else if(x.id!==x.orderId||x.subscriptionId!==null||x.productName!==null||x.duration!==null||!money(x.total)||x.total===0||!money(x.balance)||x.balance>x.total||(kind==='pending'&&x.balance!==x.total)||(kind==='balance'&&x.balance===0)||(kind==='delivery'&&x.balance!==0))throw Error('Commande invalide');
  return x as unknown as QueueRow;
 });
 return {kind,today:v.today,offset,count:v.count,rows};
}
export function queueFollowup(kind:QueueKind,row:QueueRow,today:string){
 if(kind!=='renewal')return row.total===null?null:whatsappFollowup(row.phone,{id:row.orderId,status:kind==='pending'?'pending':'confirmed',total:row.total},row.balance);
 if(!uuid(row.subscriptionId)||!date(row.day)||!date(today)||!row.productName||!/^\+[1-9][0-9]{7,14}$/.test(row.phone))return null;
 const delta=(Date.parse(row.day)-Date.parse(today))/86400000;if(delta< -30||delta>7)return null;
 const message='Bonjour, ici JC Services. Votre abonnement '+row.productName+' ('+row.duration+') '+(delta<=0?'est arrivé à échéance le ':'arrive à échéance le ')+row.day+'. Souhaitez-vous que nous vérifiions les modalités de renouvellement ? Si vous avez déjà renouvelé, merci de nous le signaler.';
 return {label:'Préparer le rappel de renouvellement sur WhatsApp',url:'https://wa.me/'+row.phone.slice(1)+'?text='+encodeURIComponent(message)};
}
