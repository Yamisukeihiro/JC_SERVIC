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
