export const PAGE_SIZE=30;
export function searchPattern(text:string):string{return '%'+text.trim().slice(0,100).replace(/[\\%_]/g,c=>'\\'+c)+'%'}
export function subscriptionStatus(start:string,end:string,today:string){const week=new Date(today+'T00:00:00Z');week.setUTCDate(week.getUTCDate()+7);return end<=today?'Expiré':start>today?'Planifié':end<=week.toISOString().slice(0,10)?'À renouveler':'Actif'}
export function remaining(total:number,payments:readonly {amount:number}[],count:number|null){if(!Number.isSafeInteger(total)||total<=0||count!==payments.length||payments.some(p=>!Number.isSafeInteger(p.amount)||p.amount<=0))return null;const paid=payments.reduce((s,p)=>s+p.amount,0);return Number.isSafeInteger(paid)&&paid<=total?total-paid:null}
