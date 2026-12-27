# JC Manager V6.0 · Suivi des abonnements

## Décisions de gestion

- Une période suivante enregistrée, en attente ou activée, écarte la demande de renouvellement de la période courante. Le registre garde les dates de la période en cours. Le calendrier affiche la dernière échéance non annulée et distingue « À activer » de « Planifié ». Une période planifiée ne prouve pas la continuité de l’accès.
- La case de relance confirme manuellement un contact pour la période et le jour courant à Ouagadougou (UTC). Il est possible de décocher une erreur le même jour. La copie et l’ouverture de WhatsApp ne confirment aucun envoi. Le lendemain, une échéance encore à traiter peut à nouveau apparaître. Les confirmations antérieures restent dans la base privée.
- L’adresse et le service déterminent le compte partagé. Les différentes durées d’un produit utilisent le même plafond. Le réglage de 1 à 50 places est conservé dans la base privée. Les places des accès actifs, prévus ou en attente restent réservées.
- Le changement d’offre crée la nouvelle fiche, reprend le compte et les notes, reproduit l’activation et la suspension, puis archive l’ancienne fiche dans une transaction unique. Les périodes historiques restent attachées à la fiche archivée. La dernière période est vérifiée sous verrou. Une réponse perdue peut être rejouée sans duplication.
- Les anciens événements déjà importés dans un agenda externe ne peuvent pas être modifiés par cette mise à jour.

## Vérifications avant mise en ligne

1. Lancer `npm run check`. Sur une base jetable, appliquer les migrations puis lancer `docs/sql/manager-v2-archive.test.sql` avec psql. Il inclut la recette V6, le rejet des rôles non autorisés, la concurrence sur la capacité et le retour à l’état initial après échec d’activation.
2. Sur la pile locale de recette, lancer `tests/manager-v2-browser.mjs`. Vérifier une copie de message, une confirmation, un changement de vue et la relecture de la capacité. Tester un renouvellement anticipé, puis le calendrier du mois suivant.
3. Avant le déploiement de l’interface, appliquer `supabase/migrations/20261227194500_manager_v2_subscription_tracking.sql` à la base cible avec le processus de migration habituel. Vérifier les trois vues avec le compte propriétaire et la disponibilité de la nouvelle opération de changement d’offre. Aucun transfert de données ni import de fichier client à effectuer.
4. Publier le frontend uniquement après validation. Si nécessaire, rétablir la version précédente du frontend en laissant en place les ajouts SQL pour conserver les confirmations et les capacités. L’ancienne interface n’utilise pas la fonction transactionnelle de changement d’offre.
