import { FAQ_DATA } from '../../../data/services.ts';

/**
 * Délais cibles configurables (à valider par le propriétaire selon sa capacité réelle).
 * Le décompte commence uniquement après vérification effective du paiement.
 */
export const ACTIVATION_TIMELINES = {
  expressLabel: '15 à 30 minutes',
  extendedLabel: 'jusqu’à 72 heures',
  startsAfterRule: 'après vérification effective du paiement',
} as const;

const faqOverrides: Record<string, { question: string; answer: string }> = {
  'faq-1': {
    question: 'Comment commander ?',
    answer:
      'Choisissez votre offre et votre formule (durée ou unité) dans le catalogue, ajoutez-la au panier, puis sélectionnez votre moyen de paiement Mobile Money ou envoyez directement votre demande préremplie sur WhatsApp. Aucune création de compte n’est requise.',
  },
  'faq-2': {
    question: 'Comment payer ?',
    answer:
      'Nous acceptons Wave, Orange Money, Moov Money et MTN Mobile Money. Vérifiez le numéro, le titulaire et le montant indiqués avant le transfert depuis votre application officielle. Transmettez la référence et la capture du reçu, puis nous contrôlons manuellement la réception réelle avant toute validation.',
  },
  'faq-3': {
    question: 'Quand mon abonnement sera-t-il activé ?',
    answer: `Le délai commence toujours ${ACTIVATION_TIMELINES.startsAfterRule}. À titre indicatif, comptez ${ACTIVATION_TIMELINES.expressLabel} pour les abonnements standards (Netflix, Spotify, ChatGPT, Canva, CapCut, Prime Video) et ${ACTIVATION_TIMELINES.extendedLabel} pour certaines offres spécifiques, comptes personnels ou accessoires. Le délai précis vous est confirmé sur WhatsApp.`,
  },
  'faq-4': {
    question: 'Comment vais-je recevoir mon produit ?',
    answer:
      'Les modalités d’activation ou de livraison sont confirmées sur WhatsApp selon votre formule, sa disponibilité et les conditions de la plateforme. Pour les accessoires, la remise ou la livraison est organisée après vérification du règlement.',
  },
  'faq-5': {
    question: 'Comment renouveler mon abonnement ?',
    answer:
      'Il n’y a aucun prélèvement automatique. Avant votre date d’échéance, écrivez-nous sur WhatsApp pour prolonger votre formule : les modalités et la date de la nouvelle période sont confirmées avant règlement.',
  },
  'faq-6': {
    question: 'Que faire en cas de problème ?',
    answer:
      'Contactez-nous sur WhatsApp en indiquant votre référence de commande et une capture d’écran du souci rencontré. Nous vérifions rapidement la situation et assurons le suivi ou le remplacement de l’accès selon les conditions de votre formule.',
  },
  'faq-7': {
    question: 'Quelles sont les conditions de remboursement ?',
    answer:
      'Les conditions d’annulation, de remplacement et de remboursement sont précisées avant règlement. Contactez JC Services avec votre référence de commande si nécessaire.',
  },
};

export const PUBLIC_FAQ = FAQ_DATA.map((f) => ({
  ...f,
  question: faqOverrides[f.id]?.question ?? f.question,
  answer: faqOverrides[f.id]?.answer ?? f.answer,
}));
