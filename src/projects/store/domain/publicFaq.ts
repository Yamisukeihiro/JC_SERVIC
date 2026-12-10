import {FAQ_DATA} from '../../../data/services.ts';
const answers:Record<string,string>={
 'faq-1':'Le délai dépend de l’offre et de sa disponibilité. Demandez une estimation avant de régler. La demande WhatsApp ne confirme ni paiement ni livraison.',
 'faq-2':'Cela dépend du type de licence et du mode d’activation. Confirmez l’éligibilité et la conservation de vos créations avant d’accepter une invitation.',
 'faq-3':'Demandez les modalités d’accès, les appareils compatibles et les restrictions de la formule. L’accès doit respecter les conditions de la plateforme.',
 'faq-4':'Contactez JC Services avec la référence de votre commande. Les conditions de prise en charge, de remplacement ou de remboursement doivent être confirmées par écrit avant achat.',
 'faq-5':'Lorsque le transfert direct est disponible, sélectionnez Wave, Orange Money, Moov Money ou MTN MoMo, vérifiez le numéro, le titulaire, le montant et les frais, puis payez dans votre application officielle. Déposez une capture et sa référence, puis contactez-nous sur WhatsApp. Le règlement est vérifié manuellement. Seuls ces quatre moyens sont proposés ; en cas d’indisponibilité, contactez-nous sur WhatsApp.',
 'faq-6':'Vous pouvez demander un renouvellement via WhatsApp. Les rappels automatiques ne sont pas encore activés.',
 'faq-7':'Les durées disponibles et le montant indicatif sont affichés dans chaque fiche. Les modalités restent à confirmer avant règlement.'
};
export const PUBLIC_FAQ=FAQ_DATA.map(f=>({...f,answer:answers[f.id]??f.answer}));
