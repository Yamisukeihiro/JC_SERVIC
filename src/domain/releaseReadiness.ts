import {approvedForSale,COMMERCIAL_REVIEWS,type Review} from './commercialReview.ts';
export type LaunchChecks={hosting:'development-only'|'commercial-confirmed';legalFinal:boolean;googleOneChannel:'whatsapp'|null;visualApproved:boolean};
export const LAUNCH_CHECKS:LaunchChecks={hosting:'development-only',legalFinal:false,googleOneChannel:'whatsapp',visualApproved:true};
export function releaseReadiness(ids:readonly string[],checks:LaunchChecks=LAUNCH_CHECKS,registry:Readonly<Record<string,Review>>=COMMERCIAL_REVIEWS){
 const pending=ids.filter(id=>!approvedForSale(id,registry));
 const blockers:string[]=[];
 if(new Set(ids).size!==ids.length||ids.some(id=>!Object.hasOwn(registry,id))||Object.keys(registry).some(id=>!ids.includes(id)))blockers.push('Registre et catalogue non concordants');
 if(!ids.length||pending.length)blockers.push('Autorisations commerciales non finalisées');
 if(checks.hosting!=='commercial-confirmed')blockers.push('Hébergement réservé au développement');
 if(!checks.legalFinal)blockers.push('Textes légaux définitifs non intégrés');
 if(checks.googleOneChannel!=='whatsapp')blockers.push('Parcours WhatsApp Google One non confirmé');
 if(!checks.visualApproved)blockers.push('Validation visuelle manquante');
 return {ready:blockers.length===0,referenceCount:ids.length,approvedCount:ids.length-pending.length,pending,blockers};
}
