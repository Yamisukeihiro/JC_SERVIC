import type { Service } from '../types/index.ts';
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
  delivery: 'À convenir avant règlement',
  guarantee: 'Conditions à confirmer par écrit',
 };
}

export const offerPath = (id: string) => id.startsWith('manager-')?'/?'+new URLSearchParams({offre:id}).toString()+'#catalogue':'/offres/' + encodeURIComponent(id) + '/';
export const offerEntry = (id: string, duration?: string) =>
 '/?' + new URLSearchParams({ offre: id, ...(duration ? { duree: duration } : {}) }).toString() + '#catalogue';
