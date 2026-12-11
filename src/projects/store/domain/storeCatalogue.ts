import type {Service,ServiceCategory} from '../../../types/index.ts';
import {durationOptions,unitPriceFor,promotionFor,type DurationOption} from '../../../domain/catalogue.ts';
import {filterCatalogue,type SortOrder} from '../../../domain/catalogueSearch.ts';
export type DurationFilter='all'|'1m'|'3m'|'6m'|'1y'|'2y'|'unit'|'pack';
export const durationFilters:[DurationFilter,string][]=[['all','Toutes les durées'],['1m','1 mois'],['3m','3 mois'],['6m','6 mois'],['1y','1 an'],['2y','2 ans'],['unit','À l’unité'],['pack','Pack fixe']];
export const collectionList=[
 {id:'entertainment',title:'Divertissement',description:'Films, séries et musique',categories:['streaming','music'],ids:['pack-cinema']},
 {id:'creators',title:'Espace créateurs',description:'Design et montage vidéo',categories:['design'],ids:['pack-crea']},
 {id:'students',title:'Univers étudiants',description:'Apprendre et s’organiser',categories:['training'],ids:['notion-business','microsoft-office-365']},
 {id:'professional',title:'Productivité professionnelle',description:'IA, code et organisation',categories:['ai','office'],ids:['pack-ia']},
] as const;
export type CollectionId=typeof collectionList[number]['id']|'all';
const families: Record<string, { id: string; title: string; description: string }> = {
 chatgpt: { id: 'chatgpt', title: 'ChatGPT', description: 'Préparez un exposé, reformulez un message ou explorez une idée avec ChatGPT. Consultez les modalités d’accès de chaque variante.' },
 claude: { id: 'claude', title: 'Claude', description: 'Avec Claude, passez d’un document à une synthèse ou d’un brouillon à un texte structuré. Comparez les variantes et leurs conditions d’accès.' },
 snapchat: { id: 'snapchat', title: 'Snapchat+', description: 'Personnalisez votre expérience sur Snapchat. Choisissez la formule mensuelle pour découvrir les options ou la formule annuelle pour un usage régulier.' },
 airpods: { id: 'airpods', title: 'AirPods / écouteurs', description: 'Comparez les variantes Pro 2 et 4, en versions Standard et Premium, pour vos appels, vos cours ou vos trajets en musique.' },
};
export const familyOf = (service: Service) => families[service.iconKey] ?? {
 id: service.id, title: service.name, description: service.description,
};
export const variantLabel=(s:Service)=>s.id==='chatgpt'?'Compte partagé':s.id==='chatgpt-personal'?'Compte personnel':s.id==='claude'?'Compte partagé':s.id==='claude-personal'?'Compte personnel':s.id==='snapchat'?'Mensuel':s.id==='snapchat-annual'?'Annuel':s.name;
export const variantsFor=(services:Service[],s:Service)=>services.filter(x=>familyOf(x).id===familyOf(s).id);
export function durationKey(o:DurationOption):DurationFilter {
 if(o.label==='1 article')return 'unit';if(o.label==='Formule Complète')return 'pack';
 if(o.label.startsWith('1 mois'))return '1m';if(o.label.startsWith('3 mois'))return '3m';if(o.label.startsWith('6 mois'))return '6m';if(o.label.startsWith('1 an')||o.label==='12 mois')return '1y';if(o.label.startsWith('2 ans')||o.label==='24 mois')return '2y';return 'all';
}
export interface Match {service:Service;option:DurationOption;price:number}
export interface StoreGroup {id:string;title:string;description:string;matches:Match[];first:Match;variantCount:number}
export interface StoreFilters {category:ServiceCategory;collection:CollectionId;query:string;sort:SortOrder;duration:DurationFilter;budget:number|null;favoritesOnly:boolean;favorites:string[];promotionsOnly?:boolean}
export const defaultFilters:StoreFilters={category:'all',collection:'all',query:'',sort:'default',duration:'all',budget:null,favoritesOnly:false,favorites:[],promotionsOnly:false};
export function browseStore(services:Service[],filter:StoreFilters):StoreGroup[]{
 const collection=collectionList.find(c=>c.id===filter.collection);
 const eligible=services.filter(s=>(filter.category==='all'||s.category===filter.category)&&(!collection||(collection.categories as readonly string[]).includes(s.category)||(collection.ids as readonly string[]).includes(s.id))&&(!filter.favoritesOnly||filter.favorites.includes(familyOf(s).id)));
 const matches=eligible.flatMap(service=>{
  const options=durationOptions(service).filter(o=>filter.duration==='all'||durationKey(o)===filter.duration).map(option=>({service,option,price:unitPriceFor(service,option)})).filter(m=>(filter.budget===null||m.price<=filter.budget)&&(!filter.promotionsOnly||!!promotionFor(m.service,m.option)));
  return options.length?[options[0]]:[];
 });
 const searched=filterCatalogue(matches.map(m=>m.service),'all',filter.query,'default');
 const result=new Map<string,StoreGroup>();
 for(const s of searched){const match=matches.find(m=>m.service.id===s.id)!;const family=familyOf(s);const existing=result.get(family.id);if(existing){existing.matches.push(match);if(match.price<existing.first.price)existing.first=match;}else result.set(family.id,{...family,matches:[match],first:match,variantCount:variantsFor(services,s).length});}
 const groups=[...result.values()];
 if(filter.sort==='price-asc')groups.sort((a,b)=>a.first.price-b.first.price);
 if(filter.sort==='price-desc')groups.sort((a,b)=>b.first.price-a.first.price);
 if(filter.sort==='name')groups.sort((a,b)=>a.title.localeCompare(b.title,'fr'));
 return groups;
}
export function readIdList(raw:string|null,allowed:string[],max=100):string[]{try{const v:unknown=JSON.parse(raw??'[]');return Array.isArray(v)?[...new Set(v.filter((x):x is string=>typeof x==='string'&&allowed.includes(x)))].slice(0,max):[]}catch{return []}}
export const rememberId=(ids:string[],id:string,max=6)=>[id,...ids.filter(x=>x!==id)].slice(0,max);
export const relatedServices=(services:Service[],service:Service)=>services.filter(s=>familyOf(s).id!==familyOf(service).id&&s.category===service.category).filter((s,i,a)=>a.findIndex(x=>familyOf(x).id===familyOf(s).id)===i).slice(0,3);
