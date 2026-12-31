import type { CatalogueCounts, CataloguePrice, CatalogueProduct } from './catalogueReconciliation.ts';
import type {Service} from '../../../types/index.ts';
import {durationOptions,whatsappOnly,unitPriceFor} from '../../../domain/catalogue.ts';
export type HistoricalState={id:string;name:string;category:string;baseDuration:string;basePrice:number;availability:'unknown'|'available'|'unavailable';active:boolean;description:string|null;logo:string|null;mime:'image/png'|'image/jpeg'|null;formulas:{label:string;months:number|null;price:number;active:boolean}[]};
const record=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=2147483647;
export function parseHistoricalCatalogue(raw:unknown,baseline:Service[]):HistoricalState[]{
 if(!Array.isArray(raw)||raw.length!==baseline.length)throw Error('Invalid catalogue coverage');
 const ids=new Set<string>();
 return raw.map(x=>{
 if(!record(x)||typeof x.id!=='string'||ids.has(x.id))throw Error('Invalid reference');
 const s=baseline.find(s=>s.id===x.id);
 // Le catalogue public masque les formules de cette offre. Le registre privé
 // garde sa tarification, y compris lors du déploiement de la nouvelle projection.
 if(s && whatsappOnly(s) && x.channel==='whatsapp'){
  if (x.name!==s.name || x.category!==s.category || typeof x.active!=='boolean' ||
      !['unknown','available','unavailable'].includes(String(x.availability))) throw Error('Invalid contact offer');
  ids.add(s.id);
  return {id:s.id,name:s.name,category:s.category,active:x.active,availability:x.availability as HistoricalState['availability'],
   baseDuration:s.duration,basePrice:s.basePrice,logo:null,mime:null,description:null,
   formulas:durationOptions(s).map(o=>({label:o.label,months:null,price:unitPriceFor(s,o),active:true}))};
 }
 if(!s||(x.name!==s.name&&!(whatsappOnly(s)&&x.name==='Google One 400 Go'))||x.category!==s.category||x.baseDuration!==s.duration||!amount(x.basePrice)||!['unknown','available','unavailable'].includes(String(x.availability))||typeof x.active!=='boolean'||(x.description!==null&&(typeof x.description!=='string'||x.description.length<10||x.description.length>1000))||(x.logo===null)!==(x.mime===null)||x.logo!==null&&(typeof x.logo!=='string'||x.logo.length>65536||!/^[A-Za-z0-9+/]+={0,2}$/.test(x.logo)||!['image/png','image/jpeg'].includes(String(x.mime)))||!Array.isArray(x.formulas))throw Error('Invalid reference');
 const options=durationOptions(s);const labels=new Set<string>();
 if(x.formulas.length!==options.length)throw Error('Invalid formula coverage');
 for(const f of x.formulas){if(!record(f)||typeof f.label!=='string'||labels.has(f.label)||!options.some(o=>o.label===f.label)||!amount(f.price)||typeof f.active!=='boolean'||(f.months!==null&&(!Number.isInteger(f.months)||![1,3,6,12,24].includes(f.months as number))))throw Error('Invalid formula');labels.add(f.label)}
 ids.add(x.id);return x as HistoricalState;
 });
}
export function applyHistoricalCatalogue(states:HistoricalState[],baseline:Service[]):Service[]{
 return baseline.flatMap(s=>{const row=states.find(x=>x.id===s.id);if(!row?.active)return [];
 const formulas=durationOptions(s).flatMap(o=>{const f=row.formulas.find(x=>x.label===o.label&&x.active);return f?[{label:f.label,months:f.months,price:f.price}]:[]});
 if(!formulas.length)return [];
 return [{...s,basePrice:row.basePrice,description:whatsappOnly(s)?s.description:row.description??s.description,logoUrl:row.logo?'data:'+row.mime+';base64,'+row.logo:undefined,customFormulas:formulas,availability:row.availability}];
 });
}

// Manager additions share the live inventory, but have no bundled reference price.

export function catalogueInventory(
  products: CatalogueProduct[],
  prices: CataloguePrice[],
  counts: CatalogueCounts
) {
  const initialProducts = products.filter(p => !p.id.startsWith('manager-'));
  const initialPrices = prices.filter(p => !p.product_id.startsWith('manager-'));
  const added = products.filter(p => p.id.startsWith('manager-'));
  const addedPrices = prices.filter(p => p.active && p.product_id.startsWith('manager-'));
  const complete = counts.products === products.length && counts.prices === prices.length;
  const priced = new Set(addedPrices.map(p => p.product_id));
  const published = added.filter(p =>
    p.active && p.availability === 'available' && priced.has(p.id)
  ).length;
  return {
    initialProducts, initialPrices, added, addedPrices, complete,
    visiblePrices: complete ? initialPrices.length + addedPrices.length : null,
    published: complete ? published : null,
    unpublished: complete ? added.length - published : null,
    initialCounts: {
      products: complete ? initialProducts.length : null,
      prices: complete ? initialPrices.length : null,
    },
  };
}
