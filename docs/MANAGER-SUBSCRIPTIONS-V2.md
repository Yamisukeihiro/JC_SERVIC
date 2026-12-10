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
