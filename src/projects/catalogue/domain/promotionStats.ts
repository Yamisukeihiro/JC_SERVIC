export type PromotionStats={promotionId:string;basis:'verified_gross_before_refunds';requests:number;orders:number;lines:number;units:number;revenue:number;savings:number;coveredLines:number;coveredRevenue:number;coveredCost:number;coveredMargin:number|null;grossMargin:number|null};
const nonnegative=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export function parsePromotionStats(v:unknown,id:string):PromotionStats{
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Statistiques invalides');
 const x=v as Record<string,unknown>;
 if(x.promotionId!==id||x.basis!=='verified_gross_before_refunds'||!['requests','orders','lines','units','revenue','savings','coveredLines','coveredRevenue','coveredCost'].every(k=>nonnegative(x[k])))throw Error('Statistiques invalides');
 const r=x as unknown as PromotionStats;
 if(r.orders>r.requests||r.orders>r.lines||r.lines>r.units||r.coveredLines>r.lines||r.coveredRevenue>r.revenue||r.coveredMargin!==(r.coveredLines>0?r.coveredRevenue-r.coveredCost:null)||r.grossMargin!==(r.lines>0&&r.lines===r.coveredLines?r.coveredRevenue-r.coveredCost:null))throw Error('Statistiques incohérentes');
 return r;
}
