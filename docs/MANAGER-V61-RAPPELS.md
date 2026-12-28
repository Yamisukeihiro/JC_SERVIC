# JC Manager V6.1 · Rappels automatiques

## Sur le téléphone du propriétaire

1. Ouvrir **Échéances**, puis **Alertes de cet appareil** sur mobile et **Rappels automatiques**. Sur ordinateur, le réglage est dans **Rappels à traiter**.
2. Régler **Début planifié** et **Expiration** indépendamment. Par défaut, le rappel de début arrive la veille et le jour même. Celui d’expiration arrive trois jours avant, la veille et le jour même. L’heure commune proposée est 8 h à Ouagadougou. Chaque groupe propose aussi un rappel sept jours avant. Décocher tout un groupe pour le désactiver.
3. Appuyer sur **Activer les rappels automatiques** et autoriser les notifications du navigateur. Sur iPhone, ouvrir l’application depuis l’écran d’accueil.
4. Appuyer sur **Tester sur cet appareil**. Fermer l’application et attendre la notification. L’essai n’utilise aucune fiche client et n’envoie aucun message WhatsApp. Toucher la notification pour ouvrir **Relances**. La connexion propriétaire reste requise. La section **Débuts planifiés** présente les démarrages qui correspondent aux jours choisis sur cet appareil. Ouvrir **Fiche** pour vérifier un accès.
5. Pour arrêter ces rappels, choisir **Désactiver les rappels automatiques**. La déconnexion explicite tente aussi de retirer cet appareil. En cas de problème de réseau, retirer l’autorisation du site dans les réglages du navigateur.

Chaque appareil a ses propres réglages. L’activation remplace l’alerte à l’ouverture sur cet appareil. Le résumé est générique, même si les noms étaient visibles dans l’ancien mode. Les anciens rappels déjà enregistrés dans l’agenda ne sont pas modifiés.

Le serveur vérifie les rappels toutes les dix minutes pendant l’heure choisie. Une seule notification groupée est prévue par jour et par appareil, en dehors des essais volontaires.

- Un début est planifié si la période a été enregistrée avant sa date de début. Le rappel inclut les accès en attente ou déjà confirmés, y compris les renouvellements. Il ne modifie jamais le statut de l’abonnement.
- L’expiration concerne la dernière période confirmée et commencée, sans nouvelle période en cours de préparation. Une période ultérieure annulée ne supprime pas le rappel.
- Les abonnements suspendus ou archivés et les périodes annulées ou déjà traitées ce jour sont exclus.

La réception dépend du réseau, des permissions et des restrictions du téléphone. Le fournisseur peut conserver la notification jusqu’à une heure. Une acceptation par le fournisseur ne garantit pas son affichage.

## Déploiement

- Valider les tests SQL sur une base jetable, les tests du service worker et le navigateur avec les services simulés. Les tests n’inscrivent aucun appareil réel.
- Appliquer la migration `20261228135000_manager_v2_push_reminders.sql`. Elle ne planifie pas d’envoi. Vérifier les droits du propriétaire, les deux tables privées et leur protection RLS.
- Déployer la fonction Supabase `jc-manager-reminders` avec `index.js` et `delivery.mjs`. Utiliser `index.js` comme point d’entrée. L’appel provient exclusivement de la tâche SQL. La fonction utilise une autorisation propre, un ticket aléatoire valable deux minutes et consommé une seule fois. Configurer `verify_jwt=false` pour ce point d’entrée. Aucune clé de service n’est envoyée au téléphone.
- Appliquer `docs/sql/manager-v61-schedule.sql` uniquement au projet hébergé de JC Manager, après la fonction. Le premier appel crée la paire de clés VAPID. La clé privée reste dans Vault. Contrôler la présence de la clé publique, de la référence Vault, de la date d’accusé et d’une seule tâche Cron active, sans afficher de secrets.
- Publier l’interface après ces vérifications. En cas d’incident, suspendre la tâche et désactiver le service avec `update jc_private.push_config_v2 set enabled=false, ticket=null where singleton`. Conserver les réglages et les clés. Les abonnements et les clients ne dépendent pas de ce service.

## Confidentialité et reprise

Le navigateur transmet uniquement son adresse de notification et ses préférences à l’application. La base limite l’inscription au propriétaire actif et à dix appareils. Le destinataire Web Push est vérifié deux fois. Aucun contenu métier ne transite dans la requête Web Push. Le service worker ne met aucune page en cache.

En cas d’échec temporaire, un nouvel essai peut avoir lieu pendant l’heure prévue. Les réponses 404 et 410 retirent l’appareil expiré. Le verrou de traitement expire après quatre minutes. Si le fournisseur a reçu l’envoi mais que sa réponse se perd, la balise de notification permet au navigateur de regrouper les alertes. Une désactivation ne peut pas rappeler un message déjà accepté.
