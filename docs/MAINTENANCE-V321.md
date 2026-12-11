# JC Services — Maintenance V3.2.1

Baseline production : `af34df6745a1ea8d9842ffe27da602e7d6d101e5` (V3.2).
Périmètre : consolidation, sans changement des tarifs, des interfaces, des données ou du paiement.
Le dépôt distinct AI Studio reste un laboratoire ; toute intégration passe par une PR et une recette.

## Procédure de livraison
- Branches temporaires feature/*, fix/*, release/* ou maintenance/* ; jamais de push forcé sur main.
- Prévisualisation et cinq contrôles CI réussis avant fusion. Privilégier squash et supprimer la branche après fusion.
- Conserver les logs d'incident jusqu'à résolution, les archives et les commits de production.
- Vérifier les URL publiques, la connexion du propriétaire, le parcours de paiement simulé et la cohérence des données.
- En cas de régression, revenir au déploiement Vercel précédent si compatible avec le schéma ; aucune migration destructive de retour automatique.

## Paramètres GitHub à confirmer/appliquer par un administrateur
Protéger main contre les suppressions et force-push, exiger PR et contrôles CI, sans imposer un approbateur supplémentaire au propriétaire unique. Activer la suppression automatique des branches fusionnées. Ne pas prétendre que ces protections sont actives avant vérification. Les identifiants de version doivent pointer sur le commit validé.

## Audit Supabase (11 décembre 2026)
58 tables public/jc_private avec RLS (25 + 33) ; 25 migrations hébergées. Aucun droit direct au niveau table sur les 33 tables privées pour anon/authenticated. Le test SQL de non-régression vérifie RLS et droits table/colonne sur la base de recette.
Advisors : 33 INFO RLS sans politique dans le schéma privé (protection volontaire) ; 1 ERROR vue public_store_catalog SECURITY DEFINER ; 8 WARN fonctions SECURITY DEFINER exécutables par anon, 8 WARN par authenticated (catégories pouvant se recouper) ; 1 WARN protection mots de passe compromis ; 42 INFO clés étrangères non indexées.
La vue catalogue filtre les produits publiés, disponibles et non archivés ainsi que les formules disponibles ; analyser les accès avant toute modification. Les RPC publiques nécessaires au Store ne doivent pas être révoquées globalement.
Bootstrap propriétaire : contrôle UID, courriel, mode owner_only et verrou transactionnel observés. Examiner les fonctions historiques et leur usage avant durcissement. Tester la moindre permission, les appels publics et les cas de refus sur une base isolée.
Aucun changement de la base hébergée dans ce lot.

## Priorités restantes
1. Vérifier et configurer les protections GitHub.
2. Vérifier les avertissements Supabase et préparer les migrations ciblées, après recette.
3. Recette authentifiée sur téléphone physique, sauvegarde restaurable (reportée par décision propriétaire), vérification des droits de commercialisation/hébergement.
4. Indexer selon charge mesurée, intégrer les propositions AI Studio selon besoin.
Aucun achat ni paiement réel lors des recettes. Les contrôles automatisés ne remplacent pas la validation utilisateur.
