# JC Manager V6.2.1 · Abonnements et comptes fournisseurs

## Corriger une période

Dans **Abonnements → Liste → Consulter la fiche**, retrouvez les dates de la période dans **Historique des périodes**.

- **Annuler la période** arrête son suivi, y compris si elle est activée. Elle reste visible avec la mention **Annulée**. Utilisez **Rétablir la période** pour revenir à son état précédent.
- **Supprimer la période** la déplace dans la corbeille de la fiche. Les autres périodes conservent leurs dates.
- Si la dernière période valide est retirée, l’abonnement passe à **Annulé**. Il ne réserve plus de place et ne génère plus de rappels. Une restauration reprend le suivi précédent, y compris une suspension.
- Une période annulée peut être remplacée par un nouveau renouvellement. Manager bloque sa restauration si les dates ou le renouvellement de la même période sont déjà pris.

Les actions concernent le suivi dans JC Manager. Elles ne résilient aucun service chez le fournisseur. Retirez manuellement les rappels déjà copiés dans un agenda externe.

## Archiver, supprimer ou restaurer

**Archiver cet abonnement** conserve la fiche dans **Archivés**. **Désarchiver l’abonnement** est disponible depuis la fiche, sauf si une autre offre la remplace.

**Supprimer l’abonnement** place la fiche et ses périodes dans la corbeille après confirmation. Sur téléphone, ouvrez **Abonnements → Liste → Statut de l’abonnement → Corbeille**. La liste inclut aussi les abonnements ayant des périodes supprimées. Ouvrez la fiche pour identifier ce qui a été retiré.

- **Restaurer** remet l’élément à sa place. Une fiche précédemment archivée retourne dans les archives. Si le client est archivé, restaurez-le d’abord.
- **Supprimer définitivement** requiert de saisir **SUPPRIMER**, puis de confirmer. Pour un abonnement, cette action efface toutes ses périodes, les événements de suivi et les marques de relance associées. Pour une période, elle se limite à la période choisie. Le client, ses autres abonnements et les réglages du compte fournisseur sont conservés.
- Les paiements, les commandes, les imports et les changements d’offre liés sont protégés. Une période dont dépend un renouvellement ne peut pas être effacée séparément. Un refus laisse les données dans la corbeille. Il n’existe aucun vidage automatique.

## Renouveler un compte fournisseur

Dans **Abonnements → Comptes partagés**, indiquez l’expiration initiale avec **Ajouter une date**. **Modifier la date** corrige une échéance. **Renouveler le compte** enregistre un prolongement.

1. Choisissez le début. Manager propose la fin précédente, ou aujourd’hui si elle est déjà passée.
2. Sélectionnez 1, 3, 6 ou 12 mois ou saisissez directement la date de fin. Elle doit dépasser l’échéance précédente et le début.
3. Vérifiez les éventuels jours sans accès. Enregistrez le renouvellement.

La fin est le premier jour sans accès. Pour un compte valable jusqu’au 31 janvier inclus, indiquez le 1er février. Un renouvellement démarrant ce même jour assure la continuité. Un début au 4 février laisse trois jours sans couverture. Les places libres passent à zéro pendant une interruption. Les périodes des clients restent inchangées.

## Déploiement et contrôle

Appliquer la migration `20261228214500_manager_v2_recycle_and_renew.sql` avant l’interface. Aucun abonnement existant ne change d’état lors de l’installation. Les trois nouvelles fonctions publiques utilisent les droits de l’appelant et vérifient le rôle propriétaire dans le schéma privé. Une trace technique minimale des opérations conserve les identifiants, l’action et l’horodatage. Les informations personnelles de la fiche et ses dates d’accès ne figurent pas dans cette trace.

Exécuter `docs/sql/manager-v621-recycle.test.sql` uniquement sur la base de test jetable. La recette navigateur utilise des données fictives, y compris pour les suppressions définitives. En cas de retour à l’interface précédente, conserver la migration et les états enregistrés.
