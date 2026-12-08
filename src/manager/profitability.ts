export type ProfitTotals={lines:number;coveredLines:number;revenue:number;coveredRevenue:number;coveredCost:number;coveredMargin:number|null;grossMargin:number|null};
export type ProfitProduct=ProfitTotals&{productId:string;productName:string};
export type ProfitReport=ProfitTotals&{from:string;to:string;basis:'created_utc_fulfilled_now';currency:'XOF';products:ProfitProduct[]};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
function totals(v:unknown):ProfitTotals{
 if(!record(v)||!integer(v.lines)||!integer(v.coveredLines)||v.lines>3000||v.coveredLines>v.lines||!integer(v.revenue)||!integer(v.coveredRevenue)||v.coveredRevenue>v.revenue||!integer(v.coveredCost))throw Error('Totaux invalides');
 if((v.lines===0)!==(v.revenue===0)||(v.coveredLines===0&&(v.coveredRevenue!==0||v.coveredCost!==0))||(v.coveredLines>0&&(v.coveredRevenue<v.coveredLines||v.coveredCost<v.coveredLines))||(v.lines===v.coveredLines&&v.revenue!==v.coveredRevenue)||v.revenue-v.coveredRevenue<v.lines-v.coveredLines)throw Error('Couverture invalide');
 const margin=v.coveredLines>0?v.coveredRevenue-v.coveredCost:null;
 const full=v.lines>0&&v.lines===v.coveredLines?margin:null;
 if(v.coveredMargin!==margin||v.grossMargin!==full)throw Error('Marge incohérente');
 return {lines:v.lines,coveredLines:v.coveredLines,revenue:v.revenue,coveredRevenue:v.coveredRevenue,coveredCost:v.coveredCost,coveredMargin:margin,grossMargin:full};
}
export function parseProfitReport(raw:unknown,from:string,to:string):ProfitReport{
 if(!record(raw)||raw.from!==from||raw.to!==to||raw.basis!=='created_utc_fulfilled_now'||raw.currency!=='XOF'||!Array.isArray(raw.products))throw Error('Rapport invalide');
 const top=totals(raw),ids=new Set<string>();
 const products=raw.products.map((v:unknown)=>{
  if(!record(v)||typeof v.productId!=='string'||!v.productId||ids.has(v.productId)||typeof v.productName!=='string'||!v.productName)throw Error('Produit invalide');
  ids.add(v.productId);const t=totals(v);if(!t.lines)throw Error('Produit vide');return {productId:v.productId,productName:v.productName,...t};
 });
 for(const k of ['lines','coveredLines','revenue','coveredRevenue','coveredCost'] as const){if(products.reduce((s,p)=>s+p[k],0)!==top[k])throw Error('Somme des produits invalide')}
 return {from,to,basis:'created_utc_fulfilled_now',currency:'XOF',...top,products};
}
// Only numeric fields may be emitted without quoting. Text is neutralized against CSV formula injection.
const cell=(v:string|number|null)=>{
 if(v===null)return '""';if(typeof v==='number')return String(v);
 const clean=v.replace(/[\u0000-\u001f\u007f]/g,' ');
 const safe=/^[\s\uFEFF]*[=+\-@]/u.test(clean)?"'"+clean:clean;
 return '"'+safe.replace(/"/g,'""')+'"';
};
export function buildProfitCsv(report:ProfitReport){
 const r=parseProfitReport(report,report.from,report.to);
 const rows=[['Du','Au','Base de période','Devise','Produit','Lignes livrées','Lignes couvertes','Ventes livrées','Ventes couvertes','Coûts directs confirmés','Marge sur ventes couvertes','Marge totale confirmée'],...r.products.map(p=>[r.from,r.to,'Commandes créées UTC et livrées à la lecture','XOF',p.productName,p.lines,p.coveredLines,p.revenue,p.coveredRevenue,p.coveredCost,p.coveredMargin,p.grossMargin])];
 return {filename:'jc-rentabilite-'+r.from+'_'+r.to+'.csv',content:'\uFEFF'+rows.map(row=>row.map(cell).join(';')).join('\r\n')+'\r\n'};
}
