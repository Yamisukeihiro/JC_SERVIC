/**
 * Délais cibles configurables (à valider par le propriétaire selon sa capacité réelle).
 * Le décompte commence uniquement après vérification effective du paiement.
 */
export const ACTIVATION_TIMELINES = {
  expressLabel: '15 à 30 minutes',
  extendedLabel: 'jusqu’à 72 heures',
  startsAfterRule: 'après vérification effective du paiement',
} as const;

export const PUBLIC_FAQ = [
  {
    id: 'faq-1',
    question: 'Comment commander et payer ?',
    answer: 'Ajoutez une formule au panier. Choisissez WhatsApp pour être accompagné, ou payez par Mobile Money. Vérifiez le destinataire et le montant avant le transfert, puis envoyez la référence et le reçu.',
  },
  {
    id: 'faq-3',
    question: 'Quel est le délai d’activation ?',
    answer: `Comptez généralement ${ACTIVATION_TIMELINES.expressLabel} pour un abonnement standard et ${ACTIVATION_TIMELINES.extendedLabel} pour certaines offres, ${ACTIVATION_TIMELINES.startsAfterRule}. Nous confirmons le délai sur WhatsApp.`,
  },
  {
    id: 'faq-5',
    question: 'Comment renouveler mon abonnement ?',
    answer: 'Écrivez-nous sur WhatsApp avant l’échéance en précisant votre formule. Nous confirmons la nouvelle période avant paiement. Aucun prélèvement automatique.',
  },
  {
    id: 'faq-6',
    question: 'Que faire si mon accès ne fonctionne pas ?',
    answer: 'Envoyez votre référence de commande et une description du problème sur WhatsApp. Gardez vos mots de passe et codes de sécurité secrets.',
  },
  {
    id: 'faq-7',
    question: 'Puis-je obtenir un remboursement ?',
    answer: 'Cela dépend des conditions de votre offre. Demandez-les par écrit avant de payer. Pour une commande déjà réglée, indiquez sa référence sur WhatsApp.',
  },
];
