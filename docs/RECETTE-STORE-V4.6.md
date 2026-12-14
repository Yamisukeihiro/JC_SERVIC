# JC Store V4.4 à V4.6

## Périmètre de la livraison

La PR 42 regroupe le parcours V4.3, les ajustements mobiles V4.4 et les contrôles commerciaux V4.5. La V5 reste une maquette séparée. Cette livraison ne modifie ni les logos ni le schéma de la base.

## Vérifications reproductibles

| Cas | Résultat attendu | Couverture |
| --- | --- | --- |
| Téléphone 320 × 640, rotation 640 × 320 | Fiche sans débordement, variantes accessibles et panier lisible. Le menu, le thème et la recherche restent utilisables. | `tests/browser-smoke.cjs` |
| Fiche et panier | L’ajout rapide ne choisit pas une variante à la place du client. Les deux accès à WhatsApp préparent la même demande. | `tests/browser-smoke.cjs` |
| 26 offres, 66 tarifs et liens de partage | La formule est conservée à l’ouverture. Le nom saisi dans le panier ne persiste pas. | `tests/store-release-browser.cjs`, `tests/store-final-browser.cjs` |
| Opérateurs, numéro invalide et relance | Le paiement direct requiert un opérateur disponible et des coordonnées valides. Deux tentatives identiques conservent la même référence. | `tests/store-commerce-browser.cjs` |
| Fin de remise | Un passage de 3 000 à 4 000 FCFA bloque les deux parcours jusqu’à confirmation, même après fermeture et réouverture du panier pendant la visite. | `tests/store-commerce-browser.cjs` |
| Offre indisponible ou catalogue non vérifié | Les commandes restent bloquées. Le retrait de l’article ou une nouvelle vérification valide permet de reprendre. | `tests/store-commerce-browser.cjs` |
| Paiement simulé et justificatif | Le justificatif et la validation manuelle passent par une instance locale de test. | `tests/manager-auth.mjs`, `tests/direct-payment-browser.cjs` |
| Promotions et abonnements | Création, activation, renouvellement, modifications et fin de campagne. | `tests/manager-v2-browser.mjs` |
| Mesure d’audience | Collecteur simulé, aucune donnée privée dans les événements vérifiés. | `tests/store-analytics-browser.cjs` |

La validation GitHub exécute `npm run check`, puis les parcours navigateur. Le test commercial du Store est lancé depuis `tests/manager-commercial-browser.cjs` avec le serveur configuré sur le port 4174. Ses réponses commerciales sont simulées et les requêtes externes restent interceptées. Ne pas soumettre de paiement, de justificatif ou de message réel sur l’aperçu.

## Vérification finale V4.6

- [ ] Contrôler la lisibilité et l’utilisation du clavier sur téléphone physique. Vérifier la rotation, le retour au catalogue et la fermeture du panier.
- [ ] Valider l’aperçu lié au dernier commit et contrôler les résultats GitHub avant publication.
- [ ] Relever la révision et le déploiement de production immédiatement avant la fusion.
- [ ] Après publication, vérifier l’accueil, les offres, les guides, le panier et l’accès privé à Manager. Comparer le manifeste de tarifs avec la référence attendue.
- [ ] En cas de régression bloquante, rétablir le déploiement de production précédent et préparer une correction Git. Aucune restauration de données n’est requise par les changements de cette PR.
