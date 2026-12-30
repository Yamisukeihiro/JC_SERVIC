# JC Manager V6.6 · Rappels d’expiration fournisseur

## Sur le téléphone

1. Ouvrir **Échéances → Alertes de cet appareil → Rappels automatiques**.
2. Dans **Expiration fournisseur**, choisir les jours souhaités parmi **7 jours avant**, **3 jours avant**, **La veille** et **Le jour même**. Tout est décoché au départ.
3. Vérifier l’heure de Ouagadougou, commune aux trois catégories de rappels. Les choix de **Début planifié** et **Expiration** concernent les clients.
4. Appuyer sur **Enregistrer les horaires**. Sur un nouvel appareil, utiliser **Activer les rappels automatiques** et autoriser les notifications.

Pour désactiver uniquement les rappels fournisseurs, décocher leurs jours et enregistrer. Si aucun jour ne doit rester coché, utiliser **Désactiver les rappels automatiques**. Chaque appareil conserve ses propres choix.

## Traiter une échéance

Une notification quotidienne regroupe les rappels dus. Elle ne contient ni nom, ni adresse, ni offre. L’ouvrir pour consulter **Échéances fournisseurs** dans les relances privées. **Gérer le compte** ouvre le service et l’adresse concernés. **Retour aux rappels** recharge les échéances après une modification.

- La date de fin est le premier jour sans couverture. Pour anticiper une coupure, choisir un rappel avant cette date.
- Une adresse utilisée pour plusieurs services peut avoir plusieurs dates. Plusieurs abonnements rattachés au même compte donnent une seule ligne. Une prolongation ne crée pas de place supplémentaire.
- Un compte avec une date et un abonnement en cours, en attente ou planifié est suivi. Les comptes actifs ou en réserve enregistrés sont aussi suivis quand ils sont vides. Les comptes retirés et les anciens comptes sans affectation ni inscription au répertoire sont exclus.
- Modifier une date recalcule les prochains rappels. Il n’y a aucun envoi aux clients ni renouvellement automatique.

## Livraison

Appliquer la migration `20261230151000_manager_v2_supplier_reminders.sql` avant l’interface. L’ancienne API reste utilisable et conserve les jours fournisseurs. Aucun changement de tâche planifiée, de fonction d’envoi, de clé ou de forfait. La recette PostgreSQL `docs/sql/manager-v66-supplier-reminders.test.sql` est réservée à une base jetable. Les essais navigateur simulent les notifications et les comptes.

En cas de retour à l’interface précédente, conserver les données et rétablir l’interface V6.6 pour gérer les choix fournisseurs. Les anciens écrans ne proposent pas ce réglage.
