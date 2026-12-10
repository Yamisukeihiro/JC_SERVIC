# JC Manager V2 — lot P0-A

## Convention de période (proposition de recette)
Date de début incluse, fin exclue : `starts_on <= today < expires_on`, calendrier UTC (Africa/Ouagadougou).
L'état « À renouveler » est un indicateur d'échéance, pas une suspension de la validité. La période est encore valide jusqu'à la veille de la date de fin. Aucune date historique n'est recalculée automatiquement.

| Début | Fin | Jour de contrôle | Statut attendu |
|---|---|---|---|
| 2026-11-09 | 2026-12-09 | 2026-12-10 | Expiré |
| 2026-11-10 | 2026-12-10 | 2026-12-10 | Expiré |
| 2026-11-11 | 2026-12-11 | 2026-12-10 | À renouveler (encore valide) |
| 2026-12-11 | 2027-01-11 | 2026-12-10 | Planifié |

## Diagnostic non destructif
- Les deux registres synchronisés sont distincts du stockage historique local.
- Pour une fiche absente, vérifier le projet Supabase réellement configuré, le rôle propriétaire et le résultat de l'enregistrement. Sur l'appareil d'origine, examiner le registre local ou exporter un JSON. Vérifier la date de fin, les données de migration et l'ID avant transfert. Ne pas effacer la source.
- Exécuter les tests unitaires et les tests SQL/navigateur avec des données synthétiques, jamais avec de vrais contacts.

## Lots suivants
P0-B : schéma canonique client/service/formule/souscription/période/événement/ledger; RLS et tests des refus; aucun paiement inventé.
P0-C : liste unique responsive, provenance et fiche client; garder les anciennes lectures jusqu'à la recette.
P0-D : prévisualisation et import idempotent des trois sources; historique préservé; bascule après comparaison.
P1 : activation et renouvellement historisés, finance distincte, échéances et rappels manuels.
P2 : automatisations optionnelles seulement après validation commerciale et sécurité.

## Publication
Aucune migration ni modification de production au lot P0-A. Pas de nouveau prestataire de paiement. Ne fusionner qu'après validation de la convention et de la recette.

## P0-B — modèle candidat (non installé)
Le fichier `docs/sql/manager-v2-p0b-schema.candidate.sql` est un brouillon SQL non exécuté automatiquement, à convertir en migration versionnée après recette sur une base isolée. Il crée six tables privées : services, plans versionnés, souscriptions, périodes, événements, registre d'import. Aucune modification aux tables de production ni au catalogue. Aucun droit direct pour les rôles navigateur. Le futur RPC doit vérifier le propriétaire, écrire période et événement dans la même transaction, interdire les modifications d'identité et préserver l'historique. Les tests de sécurité sont dans `docs/sql/manager-v2-p0b-security.test.sql`.
Le domaine TypeScript calcule indépendamment statut opérationnel et paiement. Le paiement reste issu de `jc_payments` et des preuves vérifiées ; pas de nouvelle écriture financière au P0-B.
**Point de migration :** le client existant impose un téléphone E.164 et un nom de 100 caractères. Le registre manuel accepte un téléphone vide. Ne jamais inventer de numéro ni tronquer un nom en silence. Les lignes non compatibles doivent rester dans la source et être présentées dans une liste de rapprochement; une évolution contrôlée de la contrainte client est à tester avec les parcours Store avant d'importer ces lignes. Le rapprochement par téléphone seul ne suffit pas à fusionner deux clients. Ne pas créer des plans ou prix historiques supposés.
**Critères avant bascule :** tests SQL de contraintes, de droits et de concurrence; RPC transactionnelles; export et rapprochement des trois sources; tests de non-régression Store. Le schéma candidat ne garantit pas encore l'immuabilité complète des événements ni la version des tarifs côté administration : ces écritures seront verrouillées par les RPC et testées avant ouverture.

## Porte de clôture P0-B — méthode séquentielle
Branche dédiée `feat/manager-v2-p0b-closure` issue du commit validé e7d8dcf (recette 219), sans les changements P0-C/P0-D. La branche précédente conserve ces travaux, qui doivent être repris uniquement après validation de P0-B.
Le script `manager-v2-p0b-closure.candidate.sql` permet au propriétaire de créer un contact sans téléphone (chaîne vide = non renseigné) sans modifier le contrat de l'ancienne RPC, protège les versions tarifaires, distingue jours et mois, rend les événements et le ledger append-only et conserve la preuve d'activation. Les périodes ne peuvent être supprimées. Un compteur de révision sur la souscription force la sérialisation des écritures concurrentes. La CI génère une migration via `supabase migration new manager_v2_p0b`, applique le fichier sur une base jetable, exécute les tests P0-B et la régression existante puis vérifie une course entre deux périodes chevauchantes. La migration générée est un artefact de CI; elle n'est ni commise dans supabase/migrations ni appliquée en production à ce stade.
Critères restants avant clôture: résultat complet de la CI sur le dernier commit, revue de l'intégrité et du périmètre canonique (notamment liens financiers et préférences de contact), génération et intégration de la migration versionnée, vérification de la recette et décision documentée de clôture. Ne pas déployer ni fusionner avant ces contrôles. Aucun montant, téléphone ou fiche réelle n'a été inventé.

## P0-B — intégration de la migration canonique
La recette 248 (2b3bc7d) a réussi ses quatre jobs, y compris la concurrence et les contrôles SQL. La CLI a généré `20261210112341_manager_v2_p0b.sql` (journal manager-db et artefact 16400542815). Le fichier versionné est maintenant commis dans `supabase/migrations`, avec les relations financières et préférences de contact ajoutées avant validation finale. Les candidats restent des sources de revue; la CI vérifie leur égalité octet par octet avec la migration commise et applique les migrations une seule fois.
Le modèle comprend clients, services, versions de formule, souscriptions, périodes, événements d'abonnement, registre d'import, événements de paiement, allocations aux périodes et préférences de contact. Les notes et l'adresse de compte attribuée disposent de champs dédiés, distincts du contact client. Les paiements Store sont référencés, jamais copiés en chiffre d'affaires; l'allocation ne dépasse pas le reçu et doit concerner le même client et la même commande. Les rappels sont désactivés par défaut. Les trois nouvelles tables sont privées, RLS activée, sans droit direct navigateur. Les écritures financières publiques, les remboursements, la réconciliation des références manuelles et Store et les rappels effectifs relèvent des lots fonctionnels suivants; aucun paiement ou message n'est déclenché ici.
La clôture demeure conditionnée au résultat de la recette sur le dernier commit, incluant la migration versionnée et les relations nouvelles. Aucune migration n'a été appliquée au projet Supabase hébergé. P0-C et P0-D restent suspendus.


## État de référence — recette générale 399 (10 décembre 2026)
Les anciennes sections de ce document sont des jalons historiques, non l'état courant. Les recettes 261 (P0-B), 324 (P0-C), 387 (P0-D) et 399 (P1 intégrée) ont réussi leurs quatre jobs. Référence intégrée : `ed2151c85dc2b50afff565d43a656a9b03ae6fc1`, [recette 399](https://github.com/Yamisukeihiro/JC_SERVIC/actions/runs/48572104246). Les imports locaux, le renouvellement, les écritures financières, leurs corrections, annulations et remboursements constatés, le calendrier et le tableau de bord ont été testés sur 390 et 1440 px ; le registre sur 320/390/768/1440 px. Les données sont synthétiques. La recette 398 a échoué car la migration P1 venait d'être commise alors que la CI générait et appliquait encore le candidat : le commit suivant supprime la double application et impose cmp. Les migrations P0-B, P0-C, P0-D et P1 sont désormais versionnées.
La recette P2 supplémentaire contrôle les notifications **simulées** (refus, accord, contenu générique, déduplication quotidienne, désactivation), sans notification OS réelle ni message client. Une alerte n'est tentée que pendant l'ouverture du tableau de bord. Les rappels calendrier fonctionnent après import et selon les réglages de l'application calendrier. Pas de push serveur.

### Porte de publication
- Valider les quatre jobs sur le dernier commit exact, y compris les nouveaux tests de notifications. Conserver la recette 399 comme référence intégrée connue.
- Revoir les écarts entre main et la branche intégrée : aucun changement de catalogue ou de tarifs; préserver JC Store. Vérifier que la base cible et ses migrations correspondent à la base attendue, sans écriture.
- Avant toute migration hébergée, disposer d'une sauvegarde vérifiable et d'une procédure de restauration; exporter les anciennes sources depuis les appareils concernés. Ne jamais inventer un contact ou une activation. Prévoir une fenêtre de bascule et un retour à l'interface précédente.
- Tester sur un environnement isolé avec les flags V2, V2_MIGRATION, V2_DASHBOARD, V2_FINANCE; garder ces flags désactivés sur la production jusqu'à validation de la base et des parcours. Les fonctions RPC vérifient le propriétaire, pas seulement les flags.
- Rapprocher les fiches réelles avec le propriétaire; importer explicitement après comparaison. Les anciens registres restent disponibles. Rapprocher les références communes Store/manuel avant d'additionner des totaux; les remboursements V2 ne modifient pas la trésorerie historique Store.
- La réaffectation à une même période après annulation reste un cas manuel. Les notifications système réelles dépendent de l'appareil et du navigateur; le fonctionnement hors page n'est pas garanti. Ne pas présenter ces limites comme des fonctionnalités validées.
- Contrôler JC Store, JC Manager et sa PWA après bascule. En cas d'incident, désactiver les flags et revenir au déploiement précédent; ne pas supprimer les écritures financières ni exécuter de migration destructive de retour sans plan spécifique.
Aucun déploiement ni import réel n'a été effectué dans cette recette.


## Feuille de route officielle à neuf phases
Cette structure remplace les précédents bilans à six lots. La validation technique d'une phase n'est pas une mise en production.
| Phase | État à l'ouverture de P3 |
|---|---|
| P0-A — Diagnostic | Validé |
| P0-B — Architecture canonique | Validé (261) |
| P0-C — Interface unifiée | Validé (324) |
| P0-D — Migration des données | Validé techniquement (387), reprise réelle non effectuée |
| P1 — Gestion opérationnelle et financière | Validé (399), limites documentées |
| P2 — Automatisation | Validé dans le périmètre retenu (402, notifications simulées) |
| P3 — Optimisation ergonomique | En développement |
| P4 — Recette générale | Recette intégrée 402 de référence, à refaire après P3 |
| P5 — Déploiement définitif | Préparation, aucune bascule |

### P3 — espace quotidien
Branche dédiée issue du commit dfc25833736dd3e5aa763291e4232c38a666eebe, recette 402 réussie. Sur le mode V2 propriétaire, registre par défaut, saisie à la demande avec focus sur le titre, statuts distincts, navigation vers reprise des données et anciens registres, indicateurs historiques accessibles à la demande. Le mode précédent et les autres modules ne sont pas supprimés. Les parcours navigateur sont adaptés, tests de séparation des vues sur 320/390/768/1440 px, régression des imports, renouvellements, finance et notifications à vérifier. Aucun changement SQL ni catalogue dans ce lot. En quittant un espace, enregistrer les modifications d'abord.

### P3 — clôture ergonomique et performance
Le registre charge les données du catalogue et des contacts seulement à l'ouverture du formulaire; le registre historique ne fait plus d'interrogations périodiques lorsque ses indicateurs sont masqués. Les actions de fermeture du formulaire et de la fiche restaurent le focus, Échap permet la fermeture hors écriture en cours, la recherche dispose d'un effacement rapide et le nombre de résultats est annoncé. Les contrôles tactiles et les quatre espaces sont conservés. Les tests vérifient les lectures réseau différées et la navigation clavier, sans prétendre à une certification WCAG ni à une mesure de temps de réponse en production.

### P4 — porte de recette générale
Le job `release-gate` ne s'exécute qu'après la réussite de `check`, `dependency-audit`, `manager-db` et `manager-auth`. Il vérifie aussi le périmètre des modifications contre la référence de production 50d818b18ae2146900069d91c31e08e24031ab48; tout fichier hors périmètre V2 bloque la recette. Les tests existants couvrent la boutique, les parcours anciens, les données synthétiques, l'authentification, les migrations, les droits, les périodes, les paiements, les remboursements constatés, les alertes simulées et les nouveaux parcours P3. Les cinq jobs doivent réussir sur le même commit avant d'annoncer la clôture P4. Une validation sur base locale n'est pas une validation réelle de la production. P5 demeure séparé : sauvegarde vérifiable, revue des avertissements Supabase, migration cible et bascule contrôlée.

### P5 — installation hébergée
Le 10 décembre 2026, les quatre migrations validées ont été appliquées via Supabase MCP après décision de démarrer un registre neuf sans import des anciennes fiches ni sauvegarde complète. La plateforme a attribué des horodatages de publication différents. Les fichiers SQL sont renommés sans modification du contenu, la CI est alignée sur les identifiants effectivement installés. Correspondance :
- 20261210112341 → 20261210183601 (manager_v2_p0b)
- 20261210115647 → 20261210183619 (manager_v2_p0c)
- 20261210142219 → 20261210183624 (manager_v2_p0d)
- 20261210143915 → 20261210183629 (manager_v2_p1)
Empreintes catalogue identiques avant/après chaque migration, 26 offres, 66 prix, compte propriétaire conservé; aucune table V2 sans RLS, aucun accès direct anon/authenticated, aucune RPC publique V2 exécutable par anon. Les avertissements historiques Store et Auth restent à surveiller. Ne pas rejouer les anciennes versions des fichiers SQL.
