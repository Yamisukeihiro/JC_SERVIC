import {FAQ_DATA} from '../../../data/services.ts';
const answers:Record<string,string>={
 'faq-1':'Objectif : 15 à 30 minutes après vérification du paiement pour les abonnements standards disponibles. Certaines offres spécifiques ou accessoires peuvent nécessiter jusqu’à 72 heures. Confirmez le délai de votre offre avant de régler.',
 'faq-2':'La conservation de vos créations dépend de la formule Canva Pro. Confirmez les conditions d’activation sur votre compte avant d’accepter une invitation.',
 'faq-3':'Les appareils compatibles et les modalités d’accès dépendent de la formule Netflix choisie et des conditions de la plateforme. Vérifiez ces modalités avant achat.',
 'faq-4':'Contactez JC Services sur WhatsApp avec votre référence de commande. Les conditions de remplacement ou de remboursement sont à confirmer par écrit avant achat.',
 'faq-5':'Wave, Orange Money, Moov Money et MTN MoMo. Si le transfert direct est disponible, vérifiez le numéro, le titulaire, le montant et les frais avant de payer dans votre application officielle. Déposez une capture et sa référence, puis contactez-nous sur WhatsApp. Le règlement est vérifié manuellement. Sinon, confirmez les instructions sur WhatsApp.',
 'faq-6':'Contactez JC Services sur WhatsApp avant l’expiration pour renouveler votre formule. Aucun prélèvement automatique ; les rappels automatiques ne sont pas encore activés.',
 'faq-7':'Les durées disponibles et leurs tarifs sont affichés dans chaque fiche. Confirmez les modalités avant règlement.'
};
export const PUBLIC_FAQ=FAQ_DATA.map(f=>({...f,answer:answers[f.id]??f.answer}));
