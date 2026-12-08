# Manager local sans compte

Accès direct /manager/?local=1 : aucune authentification, aucun appel Supabase, données séparées dans localStorage du navigateur. Clients, ventes, montants déclarés, soldes, échéances, modification/suppression et sauvegarde JSON. Données non chiffrées : appareil personnel verrouillé obligatoire, sauvegarde confidentielle régulière. Aucun partage, aucune synchronisation Store, aucune récupération des justificatifs ni accès Finance distant. L'accès synchronisé /manager/ reste protégé par le propriétaire unique et ses données ne sont pas modifiées. Aucune suppression du compte technique lié aux comptes de réception. Mode local explicitement sélectionné pour ne pas mélanger les deux registres.

## Application mobile PWA

Entrée stable /manager/local/ (ancien lien ?local=1 redirigé), installation depuis Chrome Android, icônes, écran autonome, cache versionné des fichiers statiques de cette entrée uniquement, aucune donnée client ou requête Supabase mise en cache par le service worker. Fonctionne hors ligne après une première visite en ligne et activation du cache. Échéances filtrables, préparation d'une nouvelle vente de renouvellement (date proposée un mois après l'échéance ou aujourd'hui si expirée, à confirmer). Aucun push ni rappel automatique ; échéances consultables à l'ouverture. Tests Chromium mobile hors ligne, sauvegarde et données locales. Pas d'APK ni publication Play Store. Le stockage local peut être effacé par Android/navigateur, sauvegarder régulièrement. La synchronisation reste séparée.

Les renouvellements sont liés à la vente précédente : un seul successeur par vente, date strictement croissante, même client. L'écran Abonnements montre uniquement les dernières ventes de chaque chaîne ; le journal conserve les anciens montants. La suppression d'une vente ayant un successeur est bloquée. Le stockage détecte également une modification intervenue dans un autre onglet avant enregistrement, sans garantir une transaction atomique inter-onglets.

## Production

Le chemin stable /manager/local/ a été publié sur jcservic.vercel.app dans la livraison isolée 83c3eb3. Ne pas importer automatiquement les données de préproduction : les origines sont séparées. La consolidation préserve ce chemin et la clé de stockage.
