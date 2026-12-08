# JC Automation V1 — files internes

Quatre files privées, recalculées à l'ouverture et à la demande : commandes en attente sans règlement, commandes confirmées avec solde positif, commandes confirmées intégralement réglées à livrer, abonnements entre J-30 et J+7 (date UTC) sans renouvellement lié non annulé. Les renouvellements manuels non liés ne peuvent pas être détectés. Les tâches ne sont pas stockées ni marquées comme réalisées ; leur disparition suit l'état métier. 30 lignes par page, compte exact, lecture stable côté SQL. Les soldes proviennent des paiements vérifiés, jamais d'une capture WhatsApp. Une ligne périmée exige une actualisation avant contact.

Owner et operator habilités uniquement, contrôle du rôle serveur, aucun accès direct au registre privé. Les liens WhatsApp sont des brouillons individuels, jamais un envoi ni un règlement. Vérifier les données et le consentement du client, ne pas envoyer de campagnes. La navigation réutilise les écrans existants et le règlement reste réservé au propriétaire.

Proposition SQL chargée exclusivement dans les tests de base jetable et Auth local. Aucun cron, notification push, changement hébergé, accès aux conversations WhatsApp ni création de commande automatique. L'intégration à la migration et la recette distante restent nécessaires. Étape suivante : historique interne des rappels, suivi de traitement et éventuellement notification consentie avec planification autorisée.

## Migration

La file privée est installée dans 20261208172049_finance_costs_and_automation_queue. Les quatre catégories ont été vérifiées avec le compte propriétaire simulé en transaction et refusées à une identité non habilitée. Aucun envoi ni tâche planifiée.
