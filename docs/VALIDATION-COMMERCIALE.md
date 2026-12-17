# Validation commerciale — à compléter avant production
Décision : pas de vidéo au lancement. 26 références et 66 tarifs préservés. La boutique reste un catalogue avec demande WhatsApp, sans paiement automatique.

## Identité et modalités à confirmer par le propriétaire
- Nom légal / raison sociale, forme juridique, adresse professionnelle, e-mail de contact, RCCM et IFU si applicables. Téléphone déjà connu : +226 60 08 40 67.
- Conditions de livraison, frais, paiement, délais, garantie et prise en charge, rétractation et remboursement selon la nature de l'offre, réclamations et règlement des litiges.
- Responsable du traitement, finalités, destinataires, conservation, droits, formalités CIL et éventuels transferts de données. Examiner notamment la future base Supabase hors Burkina Faso. Ne pas inventer de données ni publier de CGV incomplètes comme définitives.
- Confirmer le forfait d'hébergement autorisant l'exploitation commerciale. Vercel Hobby n'est pas autorisé pour cet usage ; forfait réel non accessible via la réponse de l'API. Aucun changement payant sans accord.

## Revue des offres
| Références | Points à valider |
|---|---|
| chatgpt, chatgpt-personal, pack-ia | Formule exacte Plus/Pro, conditions de partage et de revente |
| claude, claude-personal, pack-ia | Licence et modalités d'accès |
| canva, pack-crea | Éligibilité Éducation/Équipe, autorisations |
| netflix, prime, pack-cinema | Modalités de partage et droits |
| iptv | Autorisation de diffusion des contenus |
| google-one-400 | Formule et prix à convenir uniquement sur WhatsApp |
| airpods-pro-2-standard, airpods-pro-2-premium, airpods-4-standard, airpods-4-premium | Provenance, authenticité, photos et caractéristiques réelles |
| Toutes les autres références | Formules, disponibilité, droits de revente, conditions et prix |

## Références pour revue juridique
- Loi n°045-2009/AN, notamment art. 45 et 57 (identification du prestataire, informations précontractuelles) : https://ictpolicyafrica.org/en/document/w92khk51vr8?page=24 ; https://ictpolicyafrica.org/es/document/w92khk51vr8?page=30
- Commission de l'informatique et des libertés, formalités : https://cil.bf/?page_id=982
- Vercel : https://vercel.com/docs/plans/hobby ; https://vercel.com/legal/terms
Cette liste est une préparation, non un avis juridique ni une attestation de conformité. Vérifier les textes applicables et faire valider les documents avant publication.

## Critères de recette
Toutes les offres, formulaires, thèmes, liens, commandes WhatsApp et pages statiques ; pas de commande réellement envoyée pendant les tests ; contrôles de confidentialité ; revue visuelle humaine ; hébergement et conditions commerciales validés. Production main intacte.


## Point de validation du 7 décembre 2026
- Le propriétaire a approuvé visuellement la prévisualisation e7b8ecb. CI 47871259303 : 24/24 tests métier et trois jobs réussis. Vercel preview READY.
- Décision du 17 décembre 2026 pour Google One. Les 26 offres restent visibles, avec 63 tarifs publics et 66 tarifs internes dans Manager. Aucun montant ni volume de stockage sur la fiche Google One. Un contact WhatsApp ne constitue ni une vente ni un abonnement. Les forfaits gratuits sont conservés pour la phase de test.
- Le propriétaire indique avoir validé les mentions légales et CGV. Le code contient encore des pages informatives explicitement provisoires, pas les textes définitifs ni les informations légales complètes. Demander le document approuvé ou les informations manquantes avant mise en production; ne pas supprimer les réserves sur la seule base du statut.
- Droits de commercialisation et forfait d'hébergement: à traiter. Voir AUDIT-OFFRES.md et HEBERGEMENT.md.
- La vidéo est facultative. Aucun changement de tarif, aucune suppression de référence ni modification de la production. L'accord visuel ne vaut pas accord de mise en production ni autorisation de dépenses.

## Registre exécutable
Le statut de revue commerciale est maintenant indépendant du prix et du stock (`src/domain/commercialReview.ts`). Les 26 références restent en attente de justificatifs ; les packs dépendent de leurs composants. Aucun état approuvé inventé. Les libellés du catalogue, du comparateur et des fiches indiquent ce contrôle, sans révéler de justificatif. Le panier reste un parcours de démonstration sur la branche de validation ; aucune modification de disponibilité ni publication commerciale n'est autorisée par ce changement. `npm run release:check` est une vérification manuelle de prépublication, distincte des tests CI ; elle doit échouer tant que subsistent des réserves. Le build de développement reste possible. Les textes légaux définitifs restent à fournir. Le choix de Vercel Hobby ne valide pas l'hébergement commercial. Validation visuelle enregistrée pour la version précédemment approuvée ; contrôler les nouveaux libellés avant promotion.
