import {SERVICES_DATA} from '../../../data/services.ts';
import {durationOptions,unitPriceFor} from '../../../domain/catalogue.ts';
import {approvedForSale,commercialLabel} from '../../../domain/commercialReview.ts';
export type CatalogueProduct={id:string;name:string;category:string;active:boolean;availability:string;base_price:number;base_duration:string};
export type CataloguePrice={product_id:string;duration:string;unit_price:number;months:number|null;active:boolean};
export type CatalogueCounts={products:number|null;prices:number|null};
const monthsFor=(label:string):number|null=>({'1 mois':1,'3 mois (-5%)':3,'6 mois (-10%)':6,'1 an (365 jours)':12,'2 ans (Remise)':24}[label]??null);
const key=(id:string,duration:string)=>JSON.stringify([id,duration]);
export function reconcileCatalogue(products:readonly CatalogueProduct[],prices:readonly CataloguePrice[],counts:CatalogueCounts){
 const expected=SERVICES_DATA;
 const expectedPriceCount=expected.reduce((n,s)=>n+durationOptions(s).length,0);
 const productIds=new Set(expected.map(s=>s.id));
 const expectedKeys=new Set(expected.flatMap(s=>durationOptions(s).map(o=>key(s.id,o.label))));
 const extraProducts=products.filter(p=>!productIds.has(p.id));
 const extraPrices=prices.filter(p=>!expectedKeys.has(key(p.product_id,p.duration)));
 const duplicateProducts=products.length-new Set(products.map(p=>p.id)).size;
 const duplicatePrices=prices.length-new Set(prices.map(p=>key(p.product_id,p.duration))).size;
 const complete=counts.products!==null&&counts.prices!==null&&counts.products===products.length&&counts.prices===prices.length;
 const rows=expected.map(s=>{
  const product=products.find(p=>p.id===s.id);
  const differences:string[]=[];
  if(!product)differences.push('Référence absente de la base');
  else{
   if(product.name!==s.name)differences.push('Nom différent');
   if(product.category!==s.category)differences.push('Catégorie différente');
   if(product.base_duration!==s.duration)differences.push('Durée de base différente');
   if(product.base_price!==s.basePrice)differences.push('Prix de base différent');
  }
  const formulas=durationOptions(s).map(o=>{
   const actual=prices.find(p=>p.product_id===s.id&&p.duration===o.label);
   const expectedPrice=unitPriceFor(s,o);
   const expectedMonths=monthsFor(o.label);
   const matches=!!actual&&actual.unit_price===expectedPrice&&actual.months===expectedMonths;
   if(!matches)differences.push(o.label+' : '+(!actual?'tarif absent':'prix ou durée différents'));
   return {duration:o.label,expectedPrice,expectedMonths,actual,matches};
  });
  for(const p of extraPrices.filter(p=>p.product_id===s.id))differences.push('Formule supplémentaire : '+p.duration);
  return {id:s.id,name:s.name,category:s.category,basePrice:s.basePrice,product,formulas,differences,reviewLabel:commercialLabel(s.id),reviewApproved:approvedForSale(s.id)};
 });
 const mismatches=rows.filter(r=>r.differences.length>0).length;
 return {rows,complete,expectedProducts:expected.length,expectedPrices:expectedPriceCount,observedProducts:counts.products,observedPrices:counts.prices,extraProducts,extraPrices,duplicateProducts,duplicatePrices,mismatches,matchedPrices:rows.reduce((n,r)=>n+r.formulas.filter(f=>f.matches).length,0),approvedCount:rows.filter(r=>r.reviewApproved).length,parity:complete&&!mismatches&&!extraProducts.length&&!extraPrices.length&&!duplicateProducts&&!duplicatePrices};
}
