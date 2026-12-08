# JC Finance — exports CSV V1

La synthèse exporte les agrégats vérifiés de toute la période sélectionnée (XOF, encaissements, dépenses, mouvement net, nombre d'écritures, neutralisées incluses). Le journal exporte les écritures affichées : complet uniquement si la première page contient toute la période, sinon fichier identifié par page. Une période vide peut être exportée en synthèse. Aucune agrégation de pages indépendantes n'est présentée comme un journal transactionnel complet.

L'accès propriétaire est revérifié avant le téléchargement local. Les données restent dans l'environnement Manager ; aucun transfert réseau supplémentaire de contenu, aucun fichier public, aucune nouvelle transaction ni migration. Les champs textuels CSV sont cités et les préfixes de formule neutralisés. Conserver les fichiers dans un espace privé. Les montants décrivent la trésorerie, pas un bénéfice comptable. Pour un export complet volumineux, prévoir ultérieurement un RPC propriétaire avec instantané cohérent et limites explicites.

Recette : tests unitaires du CSV, journal partiel, neutralisation des corrections et formules ; téléchargement réel par Chromium en environnement Auth local. Branche de validation indépendante, déploiement automatique désactivé. Intégrer après CI et revue de concurrence.
