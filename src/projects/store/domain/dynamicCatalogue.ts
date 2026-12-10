import type {Service} from '../../../types';
const categories=['ai','design','streaming','music','office','storage','training','other'];
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
export function parseDynamicCatalogue(value:unknown):Service[]{
 if(!Array.isArray(value)||value.length>80)throw Error('Invalid dynamic catalogue');
 const ids=new Set<string>();
 return value.map(x=>{
 if(!object(x)||typeof x.id!=='string'||!/^manager-[0-9a-f-]{36}$/.test(x.id)||ids.has(x.id)||typeof x.name!=='string'||x.name.length<2||x.name.length>80||typeof x.category!=='string'||!categories.includes(x.category)||typeof x.description!=='string'||x.description.length<10||x.description.length>1000||!['image/png','image/jpeg'].includes(String(x.mime))||typeof x.logo!=='string'||x.logo.length>65536||! /^[A-Za-z0-9+/]+={0,2}$/.test(x.logo)||!Array.isArray(x.formulas)||x.formulas.length<1||x.formulas.length>5)throw Error('Invalid dynamic offer');
 const months=new Set<number>();
 const formulas=x.formulas.map(f=>{if(!object(f)||typeof f.months!=='number'||![1,3,6,12,24].includes(f.months)||months.has(f.months)||f.label!==f.months+' mois'||typeof f.price!=='number'||!Number.isSafeInteger(f.price)||f.price<1||f.price>999999999)throw Error('Invalid formula');months.add(f.months);return {label:f.label as string,months:f.months,price:f.price}}).sort((a,b)=>a.months-b.months);
 ids.add(x.id);
 return {id:x.id,name:x.name,category:x.category as Service['category'],iconKey:'custom',logoUrl:'data:'+x.mime+';base64,'+x.logo,customFormulas:formulas,basePrice:formulas[0].price,duration:formulas[0].label,description:x.description,features:[],deliveryTime:'À convenir',guarantee:'À confirmer',accountType:'Offre numérique'};
 });
}
