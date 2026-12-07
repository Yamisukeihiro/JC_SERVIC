# JC Services Manager — étape 2A

Deux migrations : structure et import initial des 26 références (66 formules tarifaires). Aucune donnée client ni aucun stock fictif. PostgreSQL / Supabase Auth ; rôles owner (propriétaire) et operator (gestion quotidienne). Les membres sont provisionnés hors application par un administrateur de base autorisé, jamais par inscription libre. Aucun secret dans GitHub.

Flux : client → commande calculée en base → confirmation → règlement vérifié manuellement par owner → livraison/activation → abonnement daté. Aucun paiement automatique, aucune collecte de mots de passe de plateformes. Les packs sans durée explicite et accessoires n'engendrent pas d'abonnement automatiquement. Les prix sont figés dans les lignes de commande. Les références de paiement doivent être vérifiées auprès du prestataire avant saisie ; les remboursements et annulations de paiements ne sont pas encore pris en charge.

## Mise en service future
1. Créer ou sélectionner un projet Supabase de développement, contrôler la région, les coûts et les sauvegardes. Ne pas appliquer sur une base existante sans revue.
2. Appliquer les migrations versionnées dans l'ordre. Créer le premier compte dans Supabase Auth ; vérifier son UUID et son identité. Insérer son UUID avec role='owner' dans jc_private.staff par le SQL Editor autorisé. Désactiver les inscriptions publiques ; activer MFA avant utilisation réelle.
3. Connecter une interface administrative à Auth et aux RPC ; ne jamais utiliser service_role dans le navigateur. Adapter la CSP à l'origine précise du projet. Le site public reste statique et inchangé jusqu'à une migration de catalogue explicitement validée.
4. Tester l'intégration réelle Auth/PostgREST, la séparation des rôles, les accès et sauvegardes avant données personnelles réelles.

CI PostgreSQL 16 utilise un substitut minimal de auth.uid() avec des UUID fictifs, uniquement en base jetable. Ce test ne valide pas l'intégration Supabase réelle. Tests transactionnels rollback. Références : https://supabase.com/docs/guides/database/postgres/row-level-security et https://supabase.com/docs/guides/database/functions.

Les formules mensuelles utilisent les mois calendaires ; le libellé 1 an (365 jours) est respecté exactement, y compris pendant une année bissextile. Les durées affichées doivent être commercialement confirmées avant activation réelle.

## Validation avec Supabase local

La troisième migration exige une session MFA de niveau `aal2` pour obtenir un rôle actif. Ce contrôle commun s'applique aux lectures RLS et aux RPC. Le travail de gestion nécessite un compte provisionné et un second facteur vérifié.

Le job `manager-auth` démarre une instance Supabase temporaire sur le runner et applique les migrations. Il utilise le service Auth pour créer des identités de test, confirme le facteur TOTP et appelle PostgREST avec les sessions correspondantes. Il couvre les visiteurs, le personnel désactivé, les utilisateurs hors équipe, les opérateurs et le propriétaire. Il vérifie aussi les 26 produits, les 66 formules, la commande, le règlement manuel, la livraison, l'échéance et l'audit. Les utilisateurs de test restent sur le runner. Le job `manager-db` conserve en parallèle ses tests SQL sur PostgreSQL 16.

## Interface de développement

L’entrée séparée `/manager/` accepte la connexion d’un membre invité, la configuration du TOTP, la vérification du rôle, la consultation paginée et la création d’un client. Le personnel consulte les commandes, clients, produits, tarifs, règlements et abonnements. Seul le propriétaire consulte le journal. Les mutations de commande, règlement et abonnement sont disponibles par les RPC testées. La session navigateur reste en mémoire et un rechargement redemande la connexion.

Les variables de compilation `JC_MANAGER_SUPABASE_URL` et `JC_MANAGER_PUBLISHABLE_KEY` sont facultatives et doivent être définies ensemble. Le build refuse les clés autres que `sb_publishable_`. Sans elles, Manager affiche un état fermé. Avant tout branchement réel, autoriser l’origine exacte du projet de développement dans la CSP pour Manager et confirmer les migrations, l’identité du premier propriétaire, le MFA, les inscriptions fermées et les sauvegardes. La boutique continue d’utiliser son catalogue local.
