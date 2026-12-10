# JC Store — audit de clôture (10 décembre 2026)

## Périmètre et preuves
Audit du code source et de la disponibilité HTTP de la boutique officielle, sans test de règlement réel ni mesure Lighthouse sur un appareil physique. Catalogue 26 références et 66 tarifs à conserver. La V4 Manager unifiée et la reprise locale ont chacune validé 4/4 jobs de CI. Le retrait des quatre modes publics a révélé un ancien filtre ContactSection incompatible avec le type restreint ; corrigé ici.

## Priorités UX
- P0 : ne pas faire croire à un paiement disponible si le verrou est fermé. Afficher l'état dans le panier et le canal de confirmation. Garder 4 moyens Mobile Money, WhatsApp comme canal, jamais un cinquième moyen.
- P1 : expliquer l'offre en haut de page, mettre en avant la recherche et les fiches ; alléger les cartes sans supprimer les conditions des fiches détaillées. Réinitialiser budget/durée quand on change d'univers/collection pour éviter les résultats involontairement vides.
- P1 : avant ouverture commerciale, confirmer les droits des 26 offres, capacité exacte Google One, textes légaux définitifs, conditions de garantie et remboursement, photos réelles des accessoires, hébergement autorisant le commerce. Les déclarations de disponibilité ne valent pas autorisation de revente.
- P1 : renforcer le contrôle structurel des justificatifs, limitation des abus, politique de conservation et recette du transfert réel avec le propriétaire ; aucun paiement public activé par cette correction.
- P2 : mesures terrain sur Android bas de gamme et réseau lent (LCP, INP, CLS), lisibilité/contraste, tests utilisateurs de découverte/commande, sans inventer des métriques.
- P2 : conserver le comparateur, favoris, guides et SEO existants ; éviter une nouvelle refonte totale.

## Clôture
Livrer la version stable après CI et déploiement vérifié. Les données locales et la reprise contrôlée restent disponibles. Aucun changement de tarifs, de coordonnées de réception, de forfait ou de droit commercial. Ne pas engager de dépense. Le projet technique et la mise en exploitation commerciale doivent être distingués.