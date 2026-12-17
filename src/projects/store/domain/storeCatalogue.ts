import type {Service,ServiceCategory} from '../../../types/index.ts';
import {durationOptions,unitPriceFor,promotionFor,whatsappOnly,type DurationOption} from '../../../domain/catalogue.ts';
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
export function comparablePrices(group: StoreGroup) {
  return group.matches.length > 1 && group.matches.every(m =>
    m.service.availability !== 'unavailable' && m.option.label === group.first.option.label
    && m.service.accountType === group.first.service.accountType);
}

export interface StoreFilters {category:ServiceCategory;collection:CollectionId;query:string;sort:SortOrder;duration:DurationFilter;budget:number|null;favoritesOnly:boolean;favorites:string[];promotionsOnly?:boolean}
export const defaultFilters:StoreFilters={category:'all',collection:'all',query:'',sort:'default',duration:'all',budget:null,favoritesOnly:false,favorites:[],promotionsOnly:false};
export function browseStore(services:Service[],filter:StoreFilters):StoreGroup[]{
 const collection=collectionList.find(c=>c.id===filter.collection);
 const eligible=services.filter(s=>(filter.category==='all'||s.category===filter.category)&&(!collection||(collection.categories as readonly string[]).includes(s.category)||(collection.ids as readonly string[]).includes(s.id))&&(!filter.favoritesOnly||filter.favorites.includes(familyOf(s).id)));
 const matches=eligible.flatMap(service=>{
  if (whatsappOnly(service) && (filter.budget !== null || filter.duration !== 'all' || filter.promotionsOnly)) return [];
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
 if (filter.sort === 'price-asc' || filter.sort === 'price-desc') {
  // Les offres sur demande sont en fin de liste, quel que soit le sens du tri.
  groups.sort((a,b) => Number(whatsappOnly(a.first.service)) - Number(whatsappOnly(b.first.service)));
 }
 return groups;
}
export function readIdList(raw:string|null,allowed:string[],max=100):string[]{try{const v:unknown=JSON.parse(raw??'[]');return Array.isArray(v)?[...new Set(v.filter((x):x is string=>typeof x==='string'&&allowed.includes(x)))].slice(0,max):[]}catch{return []}}
export const rememberId=(ids:string[],id:string,max=6)=>[id,...ids.filter(x=>x!==id)].slice(0,max);
export const relatedServices=(services:Service[],service:Service)=>services.filter(s=>familyOf(s).id!==familyOf(service).id&&s.category===service.category).filter((s,i,a)=>a.findIndex(x=>familyOf(x).id===familyOf(s).id)===i).slice(0,3);

export interface ActivePromotionSpotlight {
  service: Service;
  option: DurationOption;
  regularPrice: number;
  promoPrice: number;
  savings: number;
  percent: number;
  promotionName: string;
  endsAt: string;
}

export function activePromotionsSummary(services: Service[]): ActivePromotionSpotlight[] {
  const seen = new Set<string>();
  const items: ActivePromotionSpotlight[] = [];
  for (const service of services) {
    if (whatsappOnly(service) || service.availability === 'unavailable') continue;
    for (const option of durationOptions(service)) {
      const promo = promotionFor(service, option);
      if (!promo) continue;
      const key = `${service.id}::${option.label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const savings = promo.regularPrice - promo.price;
      const percent = Math.max(1, Math.round((savings / promo.regularPrice) * 100));
      items.push({
        service,
        option,
        regularPrice: promo.regularPrice,
        promoPrice: promo.price,
        savings,
        percent,
        promotionName: promo.promotionName,
        endsAt: promo.endsAt,
      });
    }
  }
  return items.sort((a, b) => b.percent - a.percent || b.savings - a.savings);
}

export const STORE_BUDGET_TIERS = [
  { max: 2500, label: 'Jusqu’à 2 500 FCFA' },
  { max: 5000, label: 'Jusqu’à 5 000 FCFA' },
  { max: 10000, label: 'Jusqu’à 10 000 FCFA' },
] as const;

const COMPLEMENTARY_CATEGORIES: Record<ServiceCategory, ServiceCategory[]> = {
  all: ['streaming', 'ai', 'design'],
  streaming: ['music', 'packs', 'accessories'],
  music: ['streaming', 'accessories', 'packs'],
  ai: ['design', 'office', 'packs', 'storage'],
  design: ['ai', 'packs', 'storage'],
  accessories: ['music', 'streaming', 'storage'],
  storage: ['office', 'ai', 'accessories'],
  office: ['ai', 'storage', 'training'],
  training: ['ai', 'office', 'design'],
  packs: ['storage', 'music', 'accessories'],
  other: ['ai', 'streaming', 'storage'],
};

export function complementaryServices(
  services: Service[],
  context: Service | Service[],
  limit = 3,
): Service[] {
  const anchors = Array.isArray(context) ? context : [context];
  if (anchors.length === 0) return [];
  const excludedFamilies = new Set(anchors.map((s) => familyOf(s).id));
  const anchorCategories = new Set(anchors.map((s) => s.category));
  const preferredCategories = anchors.flatMap((s) => COMPLEMENTARY_CATEGORIES[s.category] ?? []);

  const candidates = services.filter(
    (s) => s.availability !== 'unavailable' && !excludedFamilies.has(familyOf(s).id),
  );

  const scored = candidates.map((candidate) => {
    const famCount = candidates.filter((x) => familyOf(x).id === familyOf(candidate).id).length;
    const prefIndex = preferredCategories.indexOf(candidate.category);
    const sameCategory = anchorCategories.has(candidate.category) ? 1 : 0;
    const hasPromo = durationOptions(candidate).some((o) => Boolean(promotionFor(candidate, o))) ? 1 : 0;
    const score =
      (prefIndex >= 0 ? 100 - prefIndex * 10 : 0) +
      (sameCategory ? 20 : 0) +
      hasPromo * 15 -
      famCount;
    return { candidate, score };
  });

  scored.sort((a, b) => b.score - a.score);

  const picked: Service[] = [];
  const seenFamilies = new Set<string>();
  for (const { candidate } of scored) {
    const famId = familyOf(candidate).id;
    if (seenFamilies.has(famId)) continue;
    seenFamilies.add(famId);
    picked.push(candidate);
    if (picked.length >= limit) break;
  }
  return picked;
}

export function cartSavingsTotal(
  cart: { service: Service; selectedDuration: string; quantity: number; unitPrice: number }[],
): number {
  let savings = 0;
  for (const item of cart) {
    const opt = durationOptions(item.service).find((o) => o.label === item.selectedDuration);
    if (!opt) continue;
    const promo = promotionFor(item.service, opt);
    if (promo && promo.regularPrice > item.unitPrice) {
      savings += (promo.regularPrice - item.unitPrice) * item.quantity;
    }
  }
  return savings;
}

export const OPERATOR_CHECKOUT_GUIDES: Record<
  'wave' | 'orange' | 'moov' | 'mtn',
  { title: string; steps: string[] }
> = {
  wave: {
    title: 'Conseils Wave Mobile Money',
    steps: [
      'Ouvrez l’application Wave sur votre téléphone.',
      'Comparez le nom et le numéro affichés aux instructions avant de confirmer.',
      'Conservez l’ID de transaction et la capture du reçu pour le dépôt du justificatif.',
    ],
  },
  orange: {
    title: 'Conseils Orange Money',
    steps: [
      'Utilisez votre application Orange Money ou votre menu officiel Orange Money.',
      'Contrôlez le titulaire et le montant à transférer en FCFA avant de valider.',
      'Ne partagez jamais votre code secret ; gardez le SMS de confirmation pour la référence.',
    ],
  },
  moov: {
    title: 'Conseils Moov Money',
    steps: [
      'Passez par l’application Moov Money ou le menu officiel Moov Africa.',
      'Vérifiez le numéro bénéficiaire et le nom affiché avant d’autoriser le transfert.',
      'Notez la référence du reçu et faites une capture d’écran lisible.',
    ],
  },
  mtn: {
    title: 'Conseils MTN Mobile Money',
    steps: [
      'Utilisez votre menu ou application officielle MTN MoMo.',
      'Assurez-vous que le destinataire et le montant correspondent exactement à votre demande.',
      'Conservez l’identifiant de transaction pour déposer votre preuve de règlement.',
    ],
  },
};

// Renseigner uniquement les équivalences de droits validées par le responsable.
// Les logos et anciens prix ne prouvent pas le contenu commercial du pack.
const verifiedComponents: Record<string, readonly string[]> = {};

export function packSavings(
  catalogue: Service[], pack: Service, option: DurationOption,
  components = verifiedComponents[pack.id],
): number | null {
  if (pack.category !== 'packs' || pack.availability === 'unavailable' ||
      !components || components.length < 2 || new Set(components).size !== components.length ||
      !['1m', '3m', '6m', '1y', '2y'].includes(durationKey(option))) return null;
  let total = 0;
  for (const id of components) {
    const service = catalogue.find(s => s.id === id);
    if (!service || service.category === 'packs' || whatsappOnly(service) ||
        service.availability === 'unavailable') return null;
    const equivalent = durationOptions(service).find(o => o.label === option.label);
    if (!equivalent) return null;
    total += unitPriceFor(service, equivalent);
  }
  const saving = total - unitPriceFor(pack, option);
  return Number.isSafeInteger(saving) && saving > 0 ? saving : null;
}
