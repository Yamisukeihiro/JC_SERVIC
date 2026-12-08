export type DraftRevision={revision:number;basePrice:number;proposedPrice:number|null;reason:string;createdAt:string};
export type DraftHistory={activePrice:number;active:boolean;history:DraftRevision[]};
const positiveInt=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=1&&value<=2147483647;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function parseDraftHistory(input:unknown):DraftHistory{
 if(!record(input)||!positiveInt(input.activePrice)||typeof input.active!=='boolean'||!Array.isArray(input.history)||input.history.length>50)throw Error('Invalid history');
 const history=input.history.map((row:unknown)=>{
  if(!record(row)||!positiveInt(row.revision)||!positiveInt(row.basePrice)||(row.proposedPrice!==null&&!positiveInt(row.proposedPrice))||typeof row.reason!=='string'||row.reason.trim().length<3||row.reason.length>240||typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt)))throw Error('Invalid revision');
  return {revision:row.revision,basePrice:row.basePrice,proposedPrice:row.proposedPrice,reason:row.reason,createdAt:row.createdAt};
 });
 if(history.some((r,i)=>i>0&&history[i-1].revision!==r.revision+1)||history.length<50&&(history.at(-1)?.revision??1)!==1)throw Error('Incomplete history');
 return {activePrice:input.activePrice,active:input.active,history};
}
export const parseProposedPrice=(value:string):number|null=>/^[1-9][0-9]{0,9}$/.test(value)&&positiveInt(Number(value))?Number(value):null;
