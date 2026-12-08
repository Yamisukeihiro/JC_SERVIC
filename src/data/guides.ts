export interface StoreGuide {
  slug: string;
  category: string;
  title: string;
  intro: string;
  image: string;
  alt: string;
  sections: { title: string; text: string }[];
  next: { label: string; href: string };
}

export const guides: StoreGuide[] = [
  {
    slug: 'comparer-les-formules', category: 'Abonnements', title: 'Un mois ou trois mois, quelle formule choisir ?',
    intro: 'Une durée plus longue engage une somme plus élevée dès le départ. Voici comment comparer deux formules pour votre propre usage.',
    image: 'formules', alt: 'Cartes de papier crème superposées sur un fond ambré.',
    sections: [
      { title: 'Partez du mois qui vient', text: 'Une série à terminer, un devoir à rendre ou un montage à livrer ont une date de fin. Notez la période pendant laquelle vous utiliserez réellement le service. Pour un besoin ponctuel, commencez par regarder le montant total de la formule courte.' },
      { title: 'Ramenez les deux montants au mois', text: 'Ouvrez une fiche, sélectionnez une durée et notez son total en FCFA. Divisez ce montant par le nombre de mois. Faites le même calcul pour la seconde formule, puis vérifiez que son montant total respecte votre budget. Un mois que vous pensez peu utiliser compte aussi dans ce calcul.' },
      { title: 'Comparez le contenu de l’accès', text: 'Utilisez le comparateur de la boutique pour garder jusqu’à trois références côte à côte. Si la fiche propose un accès personnel ou partagé, demandez quels appareils sont admis et quelles conditions s’appliquent au renouvellement. Gardez la réponse écrite avec votre demande.' },
    ],
    next: { label: 'Comparer les offres du catalogue', href: '/#catalogue' },
  },
  {
    slug: 'choisir-ses-ecouteurs', category: 'Audio', title: 'Les bons réflexes avant de choisir ses écouteurs',
    intro: 'Deux écouteurs d’apparence proche peuvent convenir à des usages différents. Quelques questions précises vous aideront à choisir la bonne référence.',
    image: 'ecouteurs', alt: 'Écouteurs sans fil ivoire et boîtier sur un tissu vert.',
    sections: [
      { title: 'Décrivez une journée type', text: 'Écoutez-vous surtout des cours, de la musique en déplacement ou des appels ? Pour les appels, demandez un exemple de rendu du micro. Si vous les portez longtemps, renseignez-vous sur les embouts et leur taille. Notez aussi le modèle exact de votre téléphone.' },
      { title: 'Identifiez la variante', text: 'Dans la fiche écouteurs, sélectionnez la variante souhaitée avant de lire le montant. Demandez des photos réelles du boîtier, du connecteur de charge et des accessoires inclus. Faites préciser la référence, la provenance et les fonctions disponibles sur votre téléphone.' },
      { title: 'Gardez une trace des conditions', text: 'Avant tout règlement, faites confirmer le prix total, la disponibilité et la procédure à suivre si un écouteur ne charge pas à la réception. Conservez ces réponses dans le même échange pour pouvoir les retrouver facilement.' },
    ],
    next: { label: 'Voir la fiche écouteurs', href: '/offres/airpods-pro-2-standard/' },
  },
  {
    slug: 'preparer-sa-demande-whatsapp', category: 'Côté boutique', title: 'Du panier au message WhatsApp',
    intro: 'Voici ce qui se passe entre le choix d’une offre et votre échange avec JC Services, et ce que vous pouvez vérifier à chaque étape.',
    image: 'message', alt: 'Une main tient un téléphone sur un fond terracotta.',
    sections: [
      { title: 'Choisissez la bonne ligne du panier', text: 'Ouvrez une fiche, sélectionnez votre variante et sa durée, puis ajoutez-la au panier. Pour un accessoire, vérifiez aussi la quantité. Relisez chaque ligne et son montant avant de passer au récapitulatif.' },
      { title: 'Relisez le message préparé', text: 'Le bouton « Vérifier ma demande » affiche le texte qui accompagnera votre sélection. Contrôlez les références et le montant en FCFA. En ouvrant WhatsApp, vous pouvez encore modifier le texte, par exemple pour préciser le modèle de votre appareil, puis décider de l’envoyer.' },
      { title: 'Attendez la confirmation', text: 'Demandez au conseiller de confirmer la disponibilité, le montant final, le destinataire, le moyen de règlement, les frais éventuels et le délai. Le panier prépare une demande et ne débite aucun compte. Réglez seulement après confirmation ; JC Services vérifie le règlement auprès du prestataire ou constate la remise d’espèces avant livraison. Ne transmettez aucune donnée de carte. Gardez pour vous tout mot de passe, code PIN ou code de validation reçu par SMS.' },
    ],
    next: { label: 'Revoir les étapes de commande', href: '/#commande' },
  },
];
export const guidePath = (slug: string) => '/guides/' + slug + '/';
