# JC Services

Boutique d’abonnements numériques, de logiciels et d’accessoires. React, TypeScript, Vite et Tailwind CSS.

## Développement

Node.js 22 (>= 22.12) ou 24. Le lockfile est versionné.

```sh
npm ci
npm run check
npm run dev
```

Le serveur local écoute sur le port 3000. Le build de production est généré dans dist/.

## Architecture

- src/config/business.ts : marque et contact.
- src/data/services.ts : catalogue de référence et tarifs.
- src/domain/ : formules, panier, stockage.
- src/components/ : interface React.
- tests/ : tests métier Node.

## Déploiement

Branche de travail refonte/jc-services-v2, Pull Request, CI et prévisualisation Vercel. Fusion dans main uniquement après validation. Vercel : framework Vite, Node 22, npm ci, npm run build, dist.

Le panier est indicatif et les demandes sont préparées dans WhatsApp. Aucun backend, paiement confirmé ni envoi automatique n’est implémenté. Aucun secret n’est nécessaire pour cette version. Ne pas collecter de mots de passe de plateformes. Vérifier les conditions commerciales, licences, garanties et disponibilités avant mise en production.

## Identité

Bleu nuit #101331, indigo #252858, or #FFB536, ivoire #F9F4E9. Le logo de référence n’étant pas présent, un monogramme typographique provisoire est utilisé ; renseigner BUSINESS.logoPath après ajout du fichier officiel dans Public/.

## Catalogue et marques

Recherche, catégories strictes et tri dans src/domain/catalogueSearch.ts. Les ressources sont centralisées dans src/config/brandAssets.ts ; voir docs/BRAND-ASSETS.md pour leurs sources et limites.

## Parcours de commande

Panier → vérification du message → ouverture explicite de WhatsApp. Aucune confirmation de paiement ou d'envoi. Les coordonnées facultatives restent en mémoire pendant la session. L'audit npm produit un rapport séparé, sans mise à jour automatique des dépendances ; examiner les alertes avant fusion.

## Direction artistique boutique

Interface éditoriale : accueil statique, accès rapides par univers, recherche et tri conservés, cartes compactes avec choix de formule, affichage progressif du catalogue, navigation mobile fixe. Les 26 offres et leurs tarifs restent dans le catalogue de référence. Les visuels de marque en attente restent des libellés ou pictogrammes neutres.

## Catalogue V3

Les 26 références d'origine sont regroupées en 20 fiches commerciales. Les variantes restent des références distinctes dans le panier. Les filtres de budget utilisent le montant réel de la durée choisie. Comparateur de trois offres, collections, favoris et historique local sans compte. Disponibilité, photos, provenance, droits et conditions commerciales restent à confirmer. Les prix barrés sont conservés dans les données mais masqués en attendant leur validation. Aucune donnée de stock ni avis client inventé. Branche validation/catalogue-v3 exclue des déploiements automatiques Vercel ; promouvoir le commit vérifié vers refonte/jc-services-v2 après CI.

## Sécurité et validation visuelle

Suppression des dépendances Express, Gemini et dotenv inutilisées, sans changement de catalogue. Le verrouillage npm est élagué à partir des dépendances réellement accessibles et validé par npm ci. Le workflow bloque les alertes npm de niveau modéré ou supérieur. En-têtes de sécurité Vercel : CSP, anti-iframe, nosniff, politique de permissions et de référent. Captures automatiques Chromium disponibles comme artefact CI `catalogue-screenshots`. Les captures ne remplacent pas une revue visuelle humaine. Aucune clé API n'est requise.

Logo JC Services : le badge carré validé par le propriétaire est intégré via `BUSINESS.logoPath`, dans l'en-tête, le pied de page et le favicon. Les logos tiers restent documentés dans `docs/BRAND-ASSETS.md`.

## JC Store — version candidate

Le build génère 26 fiches statiques partageables, un index des offres, des informations commerciales et une page de confidentialité factuelle. Le sitemap est généré automatiquement. Les liens profonds ouvrent la variante/durée exacte du panier. La présentation publique distingue les données confirmées des conditions à vérifier ; les références et prix source restent inchangés. Voir docs/STORE-RELEASE.md avant publication.
