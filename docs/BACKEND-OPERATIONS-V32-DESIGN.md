# JC Services — opérations backend à compléter (proposition, non déployée)

## Périmètre
Analyse du schéma réel de jc-services-dev le 11 décembre 2026 en lecture seule, sans consultation de données personnelles. Les trois RPC signalées par la refonte UI sont absentes. Ce document ne constitue pas une migration. La livraison stable du catalogue et la sauvegarde/restauration restent préalables à toute application en production.

## 1. Édition d'un client
Table public.jc_customers : id, name, phone, created_at, created_by, archived_at. Le nom est limité à 1–100 caractères après trim ; le téléphone est vide ou international (+, 8–15 chiffres). Préserver les liens avec commandes, abonnements et historique.
Contrat proposé : jc_update_customer(p_id uuid, p_name text, p_phone text), propriétaire uniquement au départ, écriture atomique et contrôle de concurrence à définir. Refuser client archivé, identité inexistante, données invalides et accès non autorisé. Ne pas réécrire les snapshots des transactions antérieures. Journaliser l'action et l'identifiant de l'entité, sans recopier de PII dans le journal. Vérifier la politique d'unicité des numéros et l'effet sur recherche et création, sans inventer de fusion automatique. Public wrapper invoker et fonction privée contrôlée suivant la convention existante.

## 2. Rejet explicite d'un justificatif
Tables jc_private.direct_requests (order_id nullable, expiration, token_hash), jc_private.direct_proofs (request_id UNIQUE, référence, image PNG/JPEG <= 512 KiB). L'absence de commande n'est pas un rejet. Une suppression de preuve serait inadéquate : elle compromettrait la traçabilité et pourrait affecter le droit de reprise. Introduire un état de décision explicite ou un registre privé de décisions, après revue du cycle de vie. Ne pas confondre rejet de preuve avec remboursement ni échec réel du transfert mobile money.
Contrat proposé : jc_reject_direct_payment(p_id uuid, p_reason text), propriétaire seulement ; verrouiller la demande et vérifier preuve présente, non acceptée, état compatible ; conserver preuve et référence ; motif obligatoire borné, journalisation minimale et idempotence. Acceptance et rejection doivent être mutuellement exclusives sous concurrence. Mettre à jour les RPC de consultation client et Manager, la politique de reprise et les tests, sans divulguer la preuve, les notes internes ou le token. Décider explicitement du flux de nouvelle preuve (UNIQUE request_id actuellement) et de la réutilisation de référence. Aucun débit, remboursement ni création de commande lors d'un rejet.

## 3. Métadonnées d'un abonnement V2
Table jc_private.subscriptions_v2 : id, customer_id, service_id, historical_label (1–120), source, state, created_at, period_revision, assigned_email (<=254), note (<=4000). Le libellé historique est une donnée de référence : ne pas l'écraser silencieusement. Préférer un libellé d'affichage distinct si nécessaire. Contrat proposé : jc_update_subscription_v2 avec liste fermée de champs éditables (notes, compte attribué, éventuellement libellé d'affichage), propriétaire uniquement au départ, contrôle de version pour conflits simultanés. Pas de mot de passe, clé secrète ou identifiant d'accès sensible dans les notes. Refuser les abonnements archivés. Ne jamais modifier les périodes, prix, source, service_id, customer_id ou allocations financières via cette RPC.

## Recette avant intégration
- Exécuter dans une base jetable reconstruite à partir des migrations et du candidat catalogue exact ; pas de tests de mutation sur les données réelles.
- Autorisations : anon, non-staff, opérateur refusés pour ces nouvelles actions (politique initiale proposée), propriétaire autorisé ; vérifier l'absence de droits directs sur les tables privées et les contrôles auth.uid/staff_role.
- Validité : valeurs limites, UUID inconnus, archivage, annulation, répétition/idempotence, conflits concurrents, comportement après révocation ; audit sans données sensibles.
- Paiement : rejet/acceptation concurrents, aucune commande ni écriture financière après rejet, visibilité publique limitée au token légitime, maintien des 4 opérateurs.
- Abonnements : périodes, échéances, montants, historique et finance identiques avant/après modification.
- Catalogue : parité exacte 26 offres/66 tarifs, aucune modification des données de référence.
- Ajouter tests SQL, tests PostgREST authentifiés et parcours UI ; revue des migrations, contrôle CI et procédure de restauration avant déploiement.

## Intégration UI
Les corrections UI indépendantes restent dans JC_SERVIC_AI_STUDIO. Ne pas importer les changements SQL depuis la conception ; reporter les modifications UI par un diff examiné sur la base stable V3.1 (migration historique préalable au déploiement), et valider séparément ces extensions backend. Ne pas présenter ces RPC comme disponibles avant leur implantation et leur recette. Les branches principales et la production restent intactes.
