# JC Services — architecture par projets

La boutique et le Manager sont livrés ensemble dans un monorepo. Sept projets spécialisés organisent leurs responsabilités :

- `src/projects/store/` : Interface publique, recherche, filtres, panier, contact et fiches.
- `src/projects/manager/` : Authentification, espace propriétaire, commandes, clients, historique et navigation commune.
- `src/projects/subscriptions/` : Registre synchronisé, échéances, renouvellements et reprise locale.
- `src/projects/finance/` : Trésorerie, dépenses, rentabilité, coûts fournisseurs et exports.
- `src/projects/automation/` : Priorités et rappels opérationnels.
- `src/projects/payments/` : Règlement direct, statut, preuves et validation propriétaire.
- `src/projects/catalogue/` : Administration des offres, brouillons de tarifs et réconciliation.
- `src/shared/ui/` : composants visuels partagés.
- `src/data/`, `src/config/`, `src/types/`, `src/domain/` : données et règles de référence partagées. Les CSS historiques restent `src/editorial.css` et `src/manager/manager.css`.
- `supabase/migrations/` : base commune versionnée, accès et règles métier.
- `tests/` : recette globale et tests par module.

Les anciennes adresses d’import sont des fichiers de réexportation, pas des copies de la logique. Modifier uniquement le fichier d’implémentation dans le projet. Les points d’entrée HTML et les routes restent inchangés. Les sept projets ne sont pas des packages npm autonomes ni des services hébergés séparément. Le catalogue et la base synchronisée restent uniques.

## Commandes
`npm run test:project -- store` (ou manager, subscriptions, finance, automation, payments, catalogue) pour les tests métier ciblés. `npm run check:projects` contrôle l’organisation et les ponts. `npm run check` exécute la validation complète. Les tests SQL et navigateur authentifiés de GitHub restent nécessaires avant publication.

## Maintenance
Pour modifier un prix : données de référence et projet catalogue, avec réconciliation. Pour modifier la fiche client : subscriptions ou manager. Pour les preuves : payments. Pour les dépenses : finance. Pour les rappels : automation. Ne pas créer de nouveau stockage client ni de secret côté navigateur. Aucune modification du verrou public ou de la politique commerciale dans cette refonte.

Les raccourcis d’échéances du tableau de bord ouvrent le registre sur le filtre pertinent, sans modifier le filtre des abonnements liés aux commandes. Les recettes navigateur couvrent les deux raccourcis, la recherche du bandeau d’accueil et le suivi du justificatif. Ne pas confondre tests de simulation et paiement réel.
