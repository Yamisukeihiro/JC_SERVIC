import {FAQ_DATA} from '../data/services.ts';
const answers:Record<string,string>={
 'faq-1':'Le délai dépend de l’offre et de sa disponibilité. Demandez une estimation avant de régler. La demande WhatsApp ne confirme ni paiement ni livraison.',
 'faq-2':'Cela dépend du type de licence et du mode d’activation. Confirmez l’éligibilité et la conservation de vos créations avant d’accepter une invitation.',
 'faq-3':'Demandez les modalités d’accès, les appareils compatibles et les restrictions de la formule. L’accès doit respecter les conditions de la plateforme.',
 'faq-4':'Contactez JC Services avec la référence de votre commande. Les conditions de prise en charge, de remplacement ou de remboursement doivent être confirmées par écrit avant achat.',
 'faq-5':'Le règlement est convenu avec JC Services sur WhatsApp, et non effectué sur le site. Wave, Orange Money, Moov Money, MTN MoMo, carte bancaire (Visa / Mastercard), espèces et virement bancaire sont des préférences possibles, sous réserve de disponibilité. Vous pouvez demander un autre moyen. Attendez la confirmation du moyen disponible, du destinataire, des frais et du montant exact. Le règlement est vérifié auprès du prestataire ou la remise d’espèces est constatée avant livraison. Ne partagez jamais les données de votre carte.',
 'faq-6':'Vous pouvez demander un renouvellement via WhatsApp. Les rappels automatiques ne sont pas encore activés.',
 'faq-7':'Les durées disponibles et le montant indicatif sont affichés dans chaque fiche. Les modalités restent à confirmer avant règlement.'
};
export const PUBLIC_FAQ=FAQ_DATA.map(f=>({...f,answer:answers[f.id]??f.answer}));
