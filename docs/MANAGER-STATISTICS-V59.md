# JC Manager V5.9 — clientèle mensuelle

Module réservé au propriétaire lorsque le registre canonique V2 est activé : **Plus → Statistiques** sur mobile et ordinateur ; résumé sur le tableau de bord desktop.

- Clients du mois : client distinct avec une période non annulée qui commence dans le mois (jusqu'au jour courant).
- Nouveaux : premier début de période connu.
- Renouvellements : client distinct avec une période débutant dans le mois et liée à une période précédente.
- Clients couverts : estimation d'après les périodes activées chevauchant le mois ; ne reconstitue pas les suspensions historiques.
- Mois en cours provisoire ; aucun mois futur affiché. Comparaison de janvier avec décembre de l'année précédente. Pas de taux si le dénominateur est nul.
- Les périodes archivées sont conservées dans l'historique ; les périodes annulées sont exclues. Corrections et imports recalculent les résultats. Aucun paiement ni compte confié transmis par l'API.
- Un seul RPC agrégé, protégé par le rôle propriétaire, sans stockage local des données ni nouvelle dépendance.

Le champ **Compte confié (facultatif)** précède la sélection d'offre dans le formulaire V2 et reste disponible pour les offres personnalisées. Il utilise le champ e-mail déjà existant (aucun mot de passe). La fiche permet toujours la modification et la lecture privée.

## Déploiement

1. CI complète et recette SQL/Chromium sur base jetable.
2. Appliquer la migration additive `20261221133000_manager_v2_customer_statistics.sql` au projet Supabase après validation ; vérifier les droits et la réponse agrégée sans enregistrer de clients fictifs.
3. Vérifier l'aperçu Vercel connecté à la même base puis demander validation de la publication avant fusion vers main.
4. En cas de rollback du frontend, le RPC additif peut rester en place ; pour le retirer, supprimer d'abord public.jc_customer_statistics_v2(integer), puis jc_private.customer_statistics_v2(integer).

JC Store, catalogue public, paiement public, rappels et données existantes non modifiés.
