import type {Service} from '../types/index.ts';
import {commercialLabel} from './commercialReview.ts';
const notes:Record<string,string>={
 chatgpt:'Préciser la formule exacte (Plus ou Pro), le mode d’accès, les fonctionnalités incluses et les conditions de partage.',
 'chatgpt-personal':'Préciser la formule exacte (Plus ou Pro), les fonctionnalités incluses et les conditions d’activation personnelle.',
 claude:'Préciser la formule Claude Pro, le mode d’accès et les conditions de partage autorisées.',
 'claude-personal':'Préciser les conditions d’activation personnelle et les fonctionnalités incluses.',
 canva:'Confirmer le type de licence, l’éligibilité à l’offre Éducation ou Équipe et les conditions d’invitation.',
 capcut:'Confirmer la formule Pro, les appareils compatibles et les fonctionnalités incluses.',
 netflix:'Confirmer le mode d’accès autorisé, le nombre de profils et la qualité vidéo disponible.',
 prime:'Confirmer le mode d’accès autorisé, le territoire et les contenus inclus.',
 iptv:'Demander la liste des contenus et la preuve des droits de diffusion avant toute commande.',
 spotify:'Confirmer le type de formule, le pays du compte et les conditions d’activation.',
 snapchat:'Confirmer la formule mensuelle, la région et les modalités d’activation.',
 'snapchat-annual':'Confirmer la formule annuelle, la région et les modalités d’activation.',
 'google-one-400':'Capacité à confirmer : la référence interne indique 400 Go, tandis que l’ancienne description indiquait 100 Go. Ne pas régler avant clarification.',
 nordvpn:'Confirmer la formule, les appareils compatibles et le mode d’activation.',
 'icloud-plus':'Confirmer la capacité de stockage, la région et les modalités d’activation.',
 'duolingo-premium':'Confirmer le nom exact de la formule, la région et les fonctionnalités incluses.',
 'notion-business':'Confirmer le nombre de membres, le type de licence et les fonctionnalités incluses.',
 'microsoft-office-365':'Confirmer l’édition Microsoft 365, la durée, les applications et le type de licence.',
 'cursor-pro':'Confirmer la formule, les fonctionnalités et les limites d’utilisation.',
 'pack-cinema':'Pack Netflix + Prime Video ; confirmer les modalités et droits de chaque accès.',
 'pack-crea':'Pack Canva + CapCut ; confirmer les durées respectives et les licences.',
 'pack-ia':'Pack ChatGPT + Claude ; confirmer les formules exactes et les conditions d’accès.'
};
export function publicOffer(s:Service){
 const physical=s.category==='accessories';
 return {commercialStatus:commercialLabel(s.id),description:physical?'Comparez cette variante avec les autres écouteurs du catalogue. Demandez les photos réelles, la provenance et les caractéristiques avant achat.':notes[s.id]??'Confirmez le contenu et les modalités de cette offre.',
 type:physical?'Accessoire physique':s.category==='packs'?'Formule groupée':s.id.endsWith('-personal')?'Formule personnelle annoncée':s.id==='chatgpt'||s.id==='claude'?'Formule partagée annoncée':'Offre numérique',
 details:physical?['Photos réelles à demander','Autonomie et compatibilité à confirmer','Provenance et authenticité à vérifier']:['Formule et éligibilité à confirmer','Modalités d’activation à confirmer','Disponibilité à confirmer'],
 delivery:'À convenir avant règlement',guarantee:'Conditions à confirmer par écrit'};
}
export const offerPath=(id:string)=>'/offres/'+encodeURIComponent(id)+'/';
export const offerEntry=(id:string,duration?:string)=>'/?'+new URLSearchParams({offre:id,...(duration?{duree:duration}:{})}).toString()+'#catalogue';
