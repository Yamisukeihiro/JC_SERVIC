import type { Service } from '../types/index.ts';
import { GOOGLE_ONE_ID } from './catalogue.ts';
import { commercialLabel } from './commercialReview.ts';

function offerType(service: Service) {
 if (service.category === 'accessories') return 'Accessoire physique';
 if (service.category === 'packs') return 'Formule groupée';
 if (service.id.endsWith('-personal')) return 'Formule personnelle annoncée';
 if (service.id === 'chatgpt' || service.id === 'claude') return 'Formule partagée annoncée';
 return 'Offre numérique';
}

export function publicOffer(service: Service) {
 return {
  commercialStatus: service.id.startsWith('manager-')?'Offre publiée par JC Services':commercialLabel(service.id),
  description: service.description,
  details: service.features,
  type: offerType(service),
  delivery: 'À confirmer sur WhatsApp',
  guarantee: 'Conditions à confirmer par écrit',
 };
}

const publicId = (id:string) => id===GOOGLE_ONE_ID ? 'google-one' : id;
export const catalogueId = (id:string|null) => id==='google-one' ? GOOGLE_ONE_ID : id;
export function offerIdFromLocation(pathname: string, search: string): string | null {
 const fromQuery = new URLSearchParams(search).get('offre');
 if (fromQuery) return catalogueId(fromQuery);
 const match = /^\/offres\/([^/]+)\/?$/.exec(pathname);
 if (!match) return null;
 try {
  return catalogueId(decodeURIComponent(match[1]));
 } catch {
  return null;
 }
}
export const offerPath = (id: string) => id.startsWith('manager-')?'/?'+new URLSearchParams({offre:id}).toString()+'#catalogue':'/offres/' + encodeURIComponent(publicId(id)) + '/';
export const offerEntry = (id: string, duration?: string) =>
 '/?' + new URLSearchParams({ offre: publicId(id), ...(duration && id!==GOOGLE_ONE_ID ? { duree: duration } : {}) }).toString() + '#catalogue';
