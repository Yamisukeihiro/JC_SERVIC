# JC Manager V6.2 · Comptes partagés

## Vérifier une attribution

1. Ouvrir **Abonnements** puis **Comptes partagés**. Rechercher un service, une adresse ou le nom du client.
2. Vérifier la capacité du compte. Les boutons de réglage conservent la limite choisie entre 1 et 50 places. La valeur proposée pour un service reste indicative.
3. Choisir **Ajouter une date** dans la ligne **Expiration fournisseur**. Indiquer le premier jour où le compte ne sera plus utilisable, puis choisir **Enregistrer la date**. Si la date est inconnue, la laisser vide.
4. Ouvrir **À vérifier** pour retrouver les surcharges, les comptes expirés ou qui expirent sous sept jours, et les abonnements qui dépassent la date fournisseur. La mention **Dépasse la validité** indique les fiches concernées.

Après un renouvellement du fournisseur, utiliser **Modifier la date**. **Retirer la date** efface uniquement la date de couverture de ce compte. Le nombre de places et les périodes des clients sont conservés.

## Comprendre les places

- Une place occupée correspond à un abonnement actif, y compris à moins de sept jours de son échéance.
- Un abonnement planifié ou en attente d’activation réserve une place dès qu’un compte lui est attribué. Une prolongation sur un abonnement encore actif ne consomme pas de deuxième place.
- Le nombre de places libres est la capacité diminuée des occupations et des réservations. Un compte expiré ne propose aucune place libre. Une surcharge ne supprime aucun accès.
- Les abonnements suspendus, annulés, archivés ou expirés sont écartés. Les abonnements sans compte sont accessibles via **Sans e-mail**.
- La validité et la capacité sont communes aux différentes durées d’un même service sur la même adresse. Les services distincts restent séparés.

## Dates et confidentialité

Les dates de fin client et fournisseur sont toutes deux non incluses. Si les deux dates sont identiques, la période est couverte. Une période ultérieure non annulée est prise en compte pour le calcul de la dernière fin client. Le contrôle utilise la journée du serveur en UTC, correspondant à Ouagadougou.

Les avertissements restent dans JC Manager. Ils n’interrompent pas une saisie, ne modifient pas les dates des clients et n’envoient aucun message. Les rappels téléphoniques de la V6.1 restent inchangés. Le propriétaire est seul habilité à lire et à modifier la validité. Les dates ne sont pas ajoutées aux relances WhatsApp, au calendrier ou à la boutique.

## Vérification et installation

Appliquer la migration `20261228211000_manager_v2_account_validity.sql` avant de publier l’interface. Elle ajoute une table privée initialement vide. Aucun compte ne reçoit de date par défaut. Tester `docs/sql/manager-v62-validity.test.sql` uniquement sur une base de recette jetable. Vérifier le maintien des droits et des capacités de la V6.0, puis la saisie, la relecture et le retrait d’une date sur un compte fictif.

En cas d’incident, l’interface précédente peut être restaurée en conservant les dates privées. La lecture des comptes reste compatible avec la V6.1.
