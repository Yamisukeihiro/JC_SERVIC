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

## P0-C — interface expérimentale
La validation 219 du lot P0-B a réussi. Le nouveau panneau `ManagerSubscriptionsV2.tsx` réutilise les styles responsive du Manager et les RPC candidates (création manuelle, activation, renouvellement, lecture paginée). Il est désactivé par défaut ; `VITE_MANAGER_V2=true` doit uniquement être utilisé sur un build de recette relié à une base isolée contenant les scripts candidats. Les deux anciens registres restent accessibles. Aucun changement des données ni de la production.
La lecture V2 sélectionne la période courante avant une période future ou passée, et le filtre actif inclut les échéances à sept jours. Le paiement est volontairement affiché comme non déterminé, pas impayé. La création nécessite un client existant, le service est encore saisi librement. Les fiches client consolidées, l'historique détaillé, le catalogue versionné, la migration et les tests navigateur spécifiques V2 restent requis avant de remplacer les anciens écrans.

## P0-D — rapprochement (candidat)
Les scripts `docs/sql/manager-v2-p0d-import.candidate.sql` et `docs/sql/manager-v2-p0d-import.test.sql` ajoutent la prévisualisation paginée des sources synchronisées, une empreinte SHA-256 vérifiée à l'import, un rapprochement explicite du client manuel, un verrou par source/ID et par client, et un registre idempotent. Les unités distinctes d'un même article Store restent distinctes. Le client Store provient de la commande, le prix historique est repris sans générer de paiement. Pour une fiche manuelle, l'activation n'est reprise que sur confirmation explicite; la source d'origine et ses champs (dont adresse attribuée et note) demeurent intacts. Le registre V2 ne copie pas encore ces deux champs. Un conflit bloque la création au lieu de fusionner en silence.
La fonction locale `localMigrationPreview` présente toutes les périodes d'une sauvegarde JSON, y compris les anciennes périodes renouvelées, sans calculer de date manquante ni considérer les anciens montants comme vérifiés. Le transfert local direct, le raccordement UI de la prévisualisation, le traitement des clients sans correspondance et la migration effective restent à réaliser. Ces scripts ne sont pas des migrations de production. La CI les exécute sur PostgreSQL jetable.
