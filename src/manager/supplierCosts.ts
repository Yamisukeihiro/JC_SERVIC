export type CostEvidence={expenseId:string;revision:number;allocationId:string;amount:number;expenseVoided:boolean};
export type CostReport={itemId:string;productName:string;duration:string;quantity:number;revenue:number;allocatedCost:number;invalidAllocations:number;complete:boolean;grossMargin:number|null;evidence:CostEvidence[]};
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export const isUuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const integer=(x:unknown,min=0):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min;
export const validAllocation=(x:string)=>/^(0|[1-9][0-9]*)$/.test(x)&&Number(x)<=2147483647&&Number.isSafeInteger(Number(x));
export function parseCostReport(x:unknown,itemId:string):CostReport{
 if(!record(x)||!isUuid(itemId)||x.itemId!==itemId||typeof x.productName!=='string'||typeof x.duration!=='string'||!integer(x.quantity,1)||x.quantity>99||!integer(x.revenue,1)||!integer(x.allocatedCost)||!integer(x.invalidAllocations)||typeof x.complete!=='boolean'||!Array.isArray(x.evidence))throw Error('Rapport invalide');
 const seen=new Set<string>();let cost=0,invalid=0;
 const evidence=x.evidence.map((e:unknown)=>{
  if(!record(e)||!isUuid(e.expenseId)||seen.has(e.expenseId)||!isUuid(e.allocationId)||!integer(e.revision,1)||!integer(e.amount)||e.amount>2147483647||typeof e.expenseVoided!=='boolean')throw Error('Affectation invalide');
  seen.add(e.expenseId);if(e.expenseVoided){if(e.amount>0)invalid++}else cost+=e.amount;
  return {expenseId:e.expenseId,revision:e.revision,allocationId:e.allocationId,amount:e.amount,expenseVoided:e.expenseVoided};
 });
 if(!Number.isSafeInteger(cost)||cost!==x.allocatedCost||invalid!==x.invalidAllocations||x.complete&&(invalid!==0||cost===0)||x.grossMargin!==(x.complete?x.revenue-cost:null))throw Error('Marge incohérente');
 return {...x,evidence} as CostReport;
}
