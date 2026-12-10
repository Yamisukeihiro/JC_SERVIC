import {expenseCategories,parseFinance,type ExpenseCategory,type FinanceSnapshot} from './finance.ts';
export const MAX_FINANCE_EXPORT_ROWS=3000;
const pageSize=30;
type ReadPage=(offset:number)=>Promise<unknown>;
const totals=(s:FinanceSnapshot)=>JSON.stringify([s.from,s.to,s.received,s.spent,s.net,s.count]);
const canonical=(s:FinanceSnapshot)=>JSON.stringify([totals(s),s.rows.map(r=>[r.id,r.amount,r.category,r.paid_on,r.description,r.reference,r.voided_at,r.void_reason])]);

// Two complete, bounded scans. Detect observable changes rather than claiming
// a database transaction across separate RPC calls.
export async function collectFinanceJournal(read:ReadPage,from:string,to:string,active:()=>boolean=()=>true):Promise<FinanceSnapshot>{
 const get=async(offset:number)=>{if(!active())throw Error('Export interrompu');const raw=await read(offset);if(!active())throw Error('Export interrompu');return parseFinance(raw,from,to,offset)};
 const scan=async()=>{
  const first=await get(0);
  if(first.count>MAX_FINANCE_EXPORT_ROWS)throw Error('Plus de 3 000 écritures : réduisez la période.');
  const rows=[...first.rows];
  const expected=totals(first);
  for(let offset=pageSize;offset<first.count;offset+=pageSize){
   const next=await get(offset);
   if(totals(next)!==expected)throw Error('Données modifiées pendant la lecture');
   rows.push(...next.rows);
  }
  const result=parseFinance({...first,rows},from,to,0,MAX_FINANCE_EXPORT_ROWS);
  if(result.rows.length!==result.count||result.rows.reduce((sum,r)=>sum+(r.voided_at===null?r.amount:0),0)!==result.spent)throw Error('Journal incomplet ou incohérent');
  return result;
 };
 const first=await scan(), second=await scan();
 if(canonical(first)!==canonical(second))throw Error('Données modifiées pendant la lecture');
 return second;
}
export function expenseBreakdown(snapshot:FinanceSnapshot){
 const s=parseFinance(snapshot,snapshot.from,snapshot.to,0,MAX_FINANCE_EXPORT_ROWS);
 if(s.rows.length!==s.count||s.count>MAX_FINANCE_EXPORT_ROWS)throw Error('Journal incomplet');
 const categories=(Object.keys(expenseCategories) as ExpenseCategory[]).map(category=>{
  const rows=s.rows.filter(r=>r.category===category&&r.voided_at===null);
  return {category,label:expenseCategories[category],amount:rows.reduce((sum,r)=>sum+r.amount,0),count:rows.length};
 });
 if(categories.reduce((sum,r)=>sum+r.amount,0)!==s.spent)throw Error('Dépenses incohérentes');
 return categories;
}
