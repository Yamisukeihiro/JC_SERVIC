import type { Service } from '../types/index.ts';
// Identifiant historique conservé pour les commandes et le registre Manager.
export const GOOGLE_ONE_ID = 'google-one-400';
export const whatsappOnly = (s: Pick<Service, 'id'>) => s.id === GOOGLE_ONE_ID;
export const googleOneMessage = 'Bonjour JC Services, je souhaite choisir une formule Google One. Quelles sont les options disponibles et leurs tarifs ?';

export type ProductKind = 'physical' | 'subscription' | 'fixed-pack';
export interface DurationOption {
  label: string;
  multiplier: number;
  discountPercent: number;
}
export function productKind(service: Service): ProductKind {
  if (service.category === 'accessories' || service.duration === '1 article') return 'physical';
  if (service.duration === 'Pack') return 'fixed-pack';
  return 'subscription';
}
export function durationOptions(service: Service): DurationOption[] {
  if(service.customFormulas?.length)return service.customFormulas.map(f=>({label:f.label,multiplier:f.price/service.basePrice,discountPercent:0}));
  const kind = productKind(service);
  if (kind === 'physical') return [{ label: '1 article', multiplier: 1, discountPercent: 0 }];
  if (kind === 'fixed-pack') return [{ label: 'Formule Complète', multiplier: 1, discountPercent: 0 }];
  if (service.duration === '1 an') return [
    { label: '1 an (365 jours)', multiplier: 1, discountPercent: 0 },
    { label: '2 ans (Remise)', multiplier: 1.8, discountPercent: 10 },
  ];
  if (service.duration === '1 mois') return [
    { label: '1 mois', multiplier: 1, discountPercent: 0 },
    { label: '3 mois (-5%)', multiplier: 2.85, discountPercent: 5 },
    { label: '6 mois (-10%)', multiplier: 5.4, discountPercent: 10 },
  ];
  return [{ label: service.duration, multiplier: 1, discountPercent: 0 }];
}
export function resolveDuration(service: Service, label?: string): DurationOption | undefined {
  const options = durationOptions(service);
  if (label === undefined || label === service.duration ||
      (productKind(service) === 'fixed-pack' && label === 'Pack Formule')) return options[0];
  if (productKind(service) === 'physical' && ['1 mois', '3 mois (-5%)', '6 mois (-10%)'].includes(label)) return options[0];
  return options.find(option => option.label === label);
}
export const regularUnitPriceFor = (service: Service, option: DurationOption): number =>
  service.customFormulas?.find(f=>f.label===option.label)?.price ?? Math.round(service.basePrice * option.multiplier);

export const promotionFor=(service:Service,option:DurationOption)=>service.promotions?.find(p=>p.duration===option.label&&p.regularPrice===regularUnitPriceFor(service,option)&&p.price>0&&p.price<p.regularPrice);
export const unitPriceFor=(service:Service,option:DurationOption):number=>promotionFor(service,option)?.price??regularUnitPriceFor(service,option);
export const baseUnitPriceFor=(service:Service):number=>{const option=durationOptions(service)[0];return option?unitPriceFor(service,option):service.basePrice};

export function displayDurationLabel(service: Service, option: DurationOption): string {
  if (service.basePrice <= 0) return option.label;
  if (option.label === '3 mois (-5%)') {
    const regular = regularUnitPriceFor(service, option);
    const pct = Math.max(0, Math.min(90, Math.round((1 - regular / (service.basePrice * 3)) * 100)));
    if (pct === 5) return option.label;
    return pct > 0 ? `3 mois (-${pct}%)` : '3 mois';
  }
  if (option.label === '6 mois (-10%)') {
    const regular = regularUnitPriceFor(service, option);
    const pct = Math.max(0, Math.min(90, Math.round((1 - regular / (service.basePrice * 6)) * 100)));
    if (pct === 10) return option.label;
    return pct > 0 ? `6 mois (-${pct}%)` : '6 mois';
  }
  return option.label;
}

