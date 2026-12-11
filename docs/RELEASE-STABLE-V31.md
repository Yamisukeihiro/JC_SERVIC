# JC Services — fermeture de la version stable V3.1

## Périmètre
Manager réservé au propriétaire, sans retrait des options existantes. Store public, 26 offres et 66 formules historiques, quatre moyens de paiement, aucun transfert réel pour la recette. Les évolutions UI sont séparées dans design/ai-studio.

## Porte de livraison
- [ ] Recette PR 29 sur le SHA exact : check, manager-db, manager-auth, dependency-audit et release-gate réussis.
- [ ] Sauvegarde logique privée et restauration contrôlée hors production ; vérifier aussi les paramètres Auth, extensions, intégrations, objets Storage éventuels et historique des migrations.
- [ ] Contrôler les autorisations du propriétaire unique, les fonctions historiques de gestion et les projections publiques. Préserver les interfaces existantes ; aucun changement aveugle de droits.
- [ ] Relever les empreintes du catalogue et des tarifs, les nombres de lignes et les moyens de paiement avant/après migration. Préserver données et tarifs.
- [ ] Versionner la migration exacte appliquée, rejouer la CI, fusionner uniquement la version validée.
- [ ] Vérifier le SHA de production et l'alias Vercel. Tester Store et Manager sur bureau/mobile, paiement simulé sur base de test et persistance.
- [ ] Résoudre les conditions de l'hébergement commercial et vérifier les droits de vente. Ne pas déclarer la conformité sans preuve.
- [ ] Synchroniser design/ai-studio avec main après publication. Ne pas transmettre les secrets ou données clients à un outil de conception.

## Sauvegarde (poste privé Windows)
Installer Docker Desktop, Supabase CLI et psql selon les guides officiels. Dans un dossier privé hors dépôt, utiliser la connexion Direct ou Session pooler du projet principal. Ne jamais coller les identifiants dans un chat, un fichier public, une PR ou un log. Utiliser des variables d'environnement temporaires saisies localement. Consulter `supabase db dump --help` pour confirmer l'option de connexion de la version installée (les versions récentes documentent --remote).
Exporter les rôles, le schéma et les données selon le guide officiel : https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore . Inclure l'historique des migrations et les personnalisations des schémas gérés selon les instructions du guide. Les exports peuvent contenir des données personnelles, des secrets chiffrés et des hash de mots de passe. Stocker de façon chiffrée et locale, avec contrôle SHA-256. Ne pas versionner les dumps. Contrôler la restauration sur une instance isolée ; ne jamais restaurer dans le projet principal pour une recette. Ne pas supprimer une base existante pour créer l'environnement de test.

Documentation : https://supabase.com/docs/guides/platform/backups .
En cas de perte de connexion ou de recette incomplète, arrêter la publication. Un retour de déploiement Vercel ne restaure pas les données SQL.
