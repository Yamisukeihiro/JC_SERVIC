export const expenseCategories={supplier:'Fournisseurs',hosting:'Hébergement',communication:'Communication',marketing:'Marketing',other:'Autres'} as const;
export type ExpenseCategory=keyof typeof expenseCategories;
export type Expense={id:string;amount:number;category:ExpenseCategory;paid_on:string;description:string;reference:string;voided_at:string|null;void_reason:string|null};
export type FinanceSnapshot={from:string;to:string;received:number;spent:number;net:number;count:number;rows:Expense[]};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export const validDate=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
export const validPeriod=(from:string,to:string,today:string)=>validDate(from)&&validDate(to)&&validDate(today)&&from>='2000-01-01'&&from<=to&&to<=today&&(Date.parse(to)-Date.parse(from))/86400000<=365;
const whole=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x);
export const validExpenseAmount=(x:string)=>/^[1-9][0-9]*$/.test(x)&&Number.isSafeInteger(Number(x))&&Number(x)<=2147483647;
export function parseFinance(x:unknown,from:string,to:string,offset:number,limit=30):FinanceSnapshot{
 if(!obj(x)||x.from!==from||x.to!==to||!whole(x.received)||x.received<0||!whole(x.spent)||x.spent<0||!whole(x.net)||x.net!==x.received-x.spent||!whole(x.count)||x.count<0||!Array.isArray(x.rows)||x.rows.length!==Math.min(limit,Math.max(0,x.count-offset)))throw Error('Invalid finance');
 const seen=new Set<string>();
 for(const r of x.rows){if(!obj(r)||typeof r.id!=='string'||!/^[0-9a-f-]{36}$/i.test(r.id)||seen.has(r.id)||!whole(r.amount)||r.amount<=0||typeof r.category!=='string'||!Object.hasOwn(expenseCategories,r.category)||!validDate(r.paid_on)||r.paid_on<from||r.paid_on>to||typeof r.description!=='string'||typeof r.reference!=='string'||!(r.voided_at===null&&r.void_reason===null||typeof r.voided_at==='string'&&Number.isFinite(Date.parse(r.voided_at))&&typeof r.void_reason==='string'))throw Error('Invalid expense');seen.add(r.id)}
 return x as unknown as FinanceSnapshot;
}
