import type {Service,ServiceCategory} from '../types/index.ts';
export const CATEGORIES: {id:ServiceCategory;label:string;keywords:string}[]=[
 {id:'all',label:'Toutes les offres',keywords:''},
 {id:'ai',label:'Intelligence artificielle',keywords:'ia ai gpt chatgpt claude prompt code'},
 {id:'design',label:'Création',keywords:'design video graphisme canva capcut montage photo'},
 {id:'streaming',label:'Streaming',keywords:'cinema film serie netflix prime iptv tv 4k uhd'},
 {id:'music',label:'Musique & social',keywords:'musique music audio spotify snapchat reseaux'},
 {id:'accessories',label:'Accessoires',keywords:'airpods ecouteurs bluetooth apple chargeur cable'},
 {id:'storage',label:'Stockage & sécurité',keywords:'stockage securite cloud google vpn nord icloud drive'},
 {id:'training',label:'Formation',keywords:'formation apprentissage langue duolingo cours'},
 {id:'office',label:'Bureautique',keywords:'bureautique notion office excel powerpoint cursor organisation'},
 {id:'other',label:'Autres offres',keywords:'autre service'},
 {id:'packs',label:'Packs',keywords:'pack bundle combo promo economie reduction'},
];
export type SortOrder='default'|'price-asc'|'price-desc'|'name';
export const normalizeSearch=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('fr').trim();
export function filterCatalogue(services:Service[],category:ServiceCategory,query:string,sort:SortOrder='default'):Service[]{
 const phrase=normalizeSearch(query);
 const terms=phrase.split(/\s+/).filter(Boolean);
 const eligible=services.filter(service=>category==='all'||service.category===category);
 // Prefer a direct product-name match, then use descriptions, then category aliases.
 const names=phrase?eligible.filter(s=>normalizeSearch(s.name).includes(phrase)):eligible;
 const content=eligible.filter(service=>{
  const haystack=normalizeSearch([service.name,service.description,service.accountType,service.tag??'',...service.features].join(' '));
  return terms.every(term=>haystack.includes(term));
 });
 const aliases=eligible.filter(service=>{
  const group=CATEGORIES.find(c=>c.id===service.category);
  const haystack=normalizeSearch([service.category,group?.label??'',group?.keywords??''].join(' '));
  return terms.every(term=>haystack.includes(term));
 });
 const found=names.length?names:content.length?content:aliases;
 if(sort==='price-asc')return found.sort((a,b)=>a.basePrice-b.basePrice);
 if(sort==='price-desc')return found.sort((a,b)=>b.basePrice-a.basePrice);
 if(sort==='name')return found.sort((a,b)=>a.name.localeCompare(b.name,'fr'));
 return found;
}
