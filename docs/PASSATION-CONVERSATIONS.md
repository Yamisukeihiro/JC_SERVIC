# Passation entre conversations — JC Services
Date : 7 décembre 2026, après 21h21 UTC.

## État récupéré
- Production : main 359aea7, inchangée.
- Store preview : refonte/jc-services-v2 201028c (registre commercial).
- Travail autre conversation : validation/store-manager-integration 01098e9 (parent a225375 : fusion Store/Manager, route privée, test Auth local ; dernier commit : parcours d'invitation).
- Supabase dev iu hep (référence complète : iuhepuyfkplgznrqmxyn) : migrations manager/catalogue/manager_hardening seulement, 26 produits, 66 prix, 0 utilisateur Auth, 0 staff, 0 commande au contrôle. Aucune mutation effectuée ici.
- preview/manager-v1 est encore sur 4cdd3b7 ; ne pas confondre la prévisualisation ancienne avec la branche d'intégration.
- Vercel Hobby retenu pour développement non commercial ; aucune dépense, production non modifiée.

## Travail indépendant dans cette conversation
Branche validation/manager-catalogue-reconciliation, basée exactement sur 01098e9. Ajout d'un module de rapprochement catalogue : lecture seule, comparaison de chaque formule et des métadonnées avec le Store, compte exact, écarts et recherche/filtres, statut commercial séparé. Tests unitaires et extension de la recette Chromium authentifiée. Pas de nouvelle migration, pas de changement d'Auth, pas de changement de disponibilité/tarifs, pas de déploiement automatique. Les données de preuve demeurent privées.

## Reprise dans l'autre conversation
1. Vérifier les branches et l'état CI avant toute écriture : git fetch, git log --graph --oneline --all, comparer validation/store-manager-integration à validation/manager-catalogue-reconciliation.
2. Si le premier ref est toujours 01098e9 et les quatre jobs de la nouvelle branche réussissent, fast-forward possible après revue. Sinon, fusionner/rebaser sans écraser les travaux concurrents, résoudre conflits et refaire tous les tests. Aucun force-push.
3. Vérifier la recette d'invitation et le compte propriétaire réel (aucun utilisateur au dernier contrôle) : Auth Dashboard, inscription libre/anonymous désactivées, TOTP, UUID vérifié, owner habilité. Ne jamais partager mot de passe, clé secrète ou secret TOTP. Tester le vrai parcours avant usage.
4. Prochaine implémentation : brouillons catalogue séparés de l'instantané publié, historique et concurrence optimiste, RPC owner/AAL2, audit, validation des prix et dépendances de packs, contrôle de publication et rollback. Ne pas exposer données privées. Réconcilier avec statut commercial et noms des offres (Google One 100/400 non renseigné).
5. Reste à faire : vraie recette Supabase hébergée, recherche/pagination indépendante des modules métier, idempotence des écritures, finance, espace client, automatisations. Pas de publication commerciale tant que droits, textes légaux définitifs et hébergement autorisé ne sont pas validés.

Ce fichier décrit les travaux observés dans GitHub et Supabase ; les tests du nouveau commit doivent être confirmés dans GitHub Actions. Aucun quota ni travail en arrière-plan n'est géré par ce fichier.

## Suite : brouillons tarifaires
Branche de passation inchangée : `validation/manager-catalogue-reconciliation`. Ajout du module propriétaire `ManagerPriceDrafts`, de la migration privée `20261207000400_price_drafts.sql`, des contrôles SQL/REST et des tests du parseur. Les modifications sont exclusivement des brouillons versionnés ; absence volontaire de publication. Le projet hébergé n'a pas été migré. Confirmer les quatre jobs CI puis vérifier la migration sur le projet dev avant recette réelle. La CLI Supabase n'étant pas installée ici, le nom de migration reprend la séquence existante ; vérifier l'ordre avant intégration. Ne jamais appliquer le fixture Auth sur Supabase hébergé. Le compte propriétaire réel et la publication atomique du catalogue restent à traiter.

Recette du 7 décembre : les jobs check, audit et manager-db du rapprochement ont réussi. Le job manager-auth a validé Auth/MFA/RLS par API locale mais échoué sur la recette navigateur (débordement du tableau à 390px). Le commit d'invitation précédent échouait également sur la reconnaissance de l'invité. Correctifs : conteneur de tableau isolé, lecture pure du fragment puis effacement après montage, erreurs d'invitation explicites sans fuite de jetons ; test du fragment et de l'écran d'erreur. Retester avant fusion. Les contrôles de compte invité et d'adresse confirmée restent obligatoires.

## Suite : versions candidates privées
Ajout d'une migration 00500 et d'un module de prévisualisation, gel et historique du catalogue. Les instantanés contiennent les 26 offres/66 formules, les changements et les révisions source. Le gel exige owner/AAL2, contrôle de concurrence, journalisation et ne modifie aucune donnée active. Le contrôle des remises et des identifiants exacts est côté interface à ce stade : à rendre obligatoire côté serveur avant toute activation. Aucun RPC de publication, aucune restauration active, aucune exposition publique. Prochaine étape : finaliser la recette Auth/navigateur, valider les migrations sur dev, définir le contrat de synchronisation et une publication atomique côté base avec barrières commerciales et rollback, puis relier le Store. Conserver main et la branche de l'autre conversation intactes.

## Correction de la recette et validation serveur
Le test navigateur utilisait une navigation vers le même chemin `/manager/` avec un fragment : la page déjà ouverte ne remontait pas le composant. Capture du fragment avant création du SDK, suppression immédiate de l'adresse, rechargement sur nouvelle invitation par hashchange, sans affaiblir la vérification du compte. Migration 00500 non appliquée : contrôles exacts des 26 ID, couverture 66 formules, règles de durées/remises côté serveur, ordre monotone des versions. Tests d'incohérence et de chaînage. La comparaison des métadonnées statiques reste côté interface ; pas d'activation publique. CI à confirmer avant migration et prévisualisation.

## Déploiement et refonte ergonomique
La CI 47926565402 du commit 8b627a4 a réussi ses quatre jobs. Migrations hébergées price_drafts 20261207220115 et catalogue_candidates 20261207220119 appliquées, parité 26/66 sans écart, 0 avertissement advisor, 0 utilisateur/staff. Preview manager-v1 déployée sur 8b627a4 (READY). Retour propriétaire : résultat non satisfaisant, motif précis non spécifié. Refonte proposée sur la branche de validation : espace de travail à navigation dédiée, écran de connexion contextualisé, états vides, vue ordinateur et mobile. Aucun changement de rôle, prix, migration ni de production. La création du compte owner et la recette réelle demeurent requises. Ne pas présenter le nouveau design comme validé par le propriétaire.


## Refonte V2 approuvée — plan d'implémentation
Le propriétaire a demandé de repenser design, accès, fonctionnalités et gestion quotidienne. Le plan détaillé est dans `docs/MANAGER-V2-PLAN.md`. Base b2e9395 ; vérifier CI avant toute promotion. Le document est une feuille de route, pas une attestation de fonctionnalités déjà livrées. Priorité immédiate : finaliser accès et interface puis dashboard et parcours de vente. Préserver les branches et les migrations hébergées.

## Lot V2 — ergonomie métier
Navigation par module isolé, tâches prioritaires sur agrégats réels, fiches client/commande, recherche serveur des clients, listes filtrées et pagination exacte, détail du règlement et solde seulement si complet, journal propriétaire, paramètres et affichage/masquage du mot de passe. Les vues de sélection des commandes et unités d’abonnement restent limitées et demandent une recherche indépendante; aucun renouvellement lié, reset password ni publication active n’est livré par ce lot. Tests CI avant preview. Aucune mutation de la base ni de main. Recette owner hébergée encore nécessaire.

## Accès V2 — récupération du mot de passe
Ajout du parcours de demande par e-mail avec réponse générique, traitement du fragment recovery, mise à jour du mot de passe par Supabase, déconnexion locale et retour à la connexion normale avec MFA. Le lien ne donne aucun droit staff. Tests locaux via génération de lien Supabase et navigateur. La livraison réelle des e-mails dépend de la configuration Auth/SMTP et des URL autorisées du projet hébergé, qui ne sont pas encore vérifiées. Aucune création de compte ni modification Auth distante.

## Flux de vente V2
Les requêtes de listes sont limitées au module actif ; recherche indépendante des commandes confirmées par nom de client, sélection des articles livrés par offre et unités restantes, solde vérifié avant saisie d'un paiement, passage direct de la fiche commande au règlement. Les sélecteurs sont plafonnés à 50 résultats et filtrables, les écritures utilisent toujours les RPC contrôlés. Pas de modification de schéma, prix ni production. Le renouvellement lié et l'idempotence globale des créations restent à développer ; recette navigateur complète nécessaire.

## Flux V2 — renouvellement et espace catalogue
Préparation d'une nouvelle commande à partir d'un abonnement existant, client/offre/formule préremplis à partir de relations Supabase vérifiées, refus de soumettre une formule inactive/indisponible, sans mutation ni prolongation automatique de l'abonnement. Le lien persistant et l'idempotence du renouvellement restent à développer ; l'interface le précise. Catalogue séparé en trois vues (actif, préparer tarifs, versions privées), accès owner pour les deux dernières. Aucun changement de schéma ni des tarifs. Tests unitaires du préremplissage ajoutés ; recette navigateur à confirmer.

## Idempotence et renouvellement lié
Migration additive 00600 non appliquée : journal privé de requêtes, wrapper invoker + vérification staff/AAL2, verrou transactionnel par requête, retour du même résultat pour le même acteur/contenu, rejet d'une réutilisation modifiée. Renouvellement lié à la source en base, client/offre/formule imposés par la source, une commande non annulée par abonnement, nouvelle tentative après annulation possible. Interface V2 utilise le nouveau RPC pour créations clients/commandes et conserve le même identifiant en cas d'échec ambigu tant que le contenu et le module restent inchangés. Limites : les anciens RPC restent disponibles pour compatibilité, l'identifiant de tentative n'est pas conservé après rechargement/fermeture; pas de déduplication des clients par téléphone ni des ventes intentionnellement différentes. Les règlements et activations conservent leurs contraintes existantes. Aucune prolongation automatique, aucun prix actif modifié. CLI absente : nom séquentiel selon les migrations existantes. Tests SQL/REST et unitaires à valider avant application distante et prévisualisation.

## Intégration hébergée et édition groupée
Recette 47999063184 : quatre jobs réussis. Migration operation_requests appliquée au dev (20261208061241), 26 offres / 66 tarifs, aucun utilisateur ni staff, contrôles de sécurité sans avertissement. Preview manager-v1 sur 5d1d08d, déploiement READY F4N5TMvmN8sZQKx9sV1XCxtKizqH. Migration additive 00700 préparée (nom séquentiel, CLI indisponible dans le parcours actuel) : édition groupée owner/AAL2, calcul SQL des remises, verrouillage déterministe et révisions attendues, transaction atomique, rejeu de requête, abandon des brouillons revenant au prix actif. UI dédiée et historique individuel avancé. Aucun changement actif ; attendre CI avant migration distante et preview.
