# JC Manager unique — proposition de retrait du registre autonome

Décision utilisateur : un seul Manager, même application et même base Supabase sur tous les appareils. La PWA principale démarre sur /manager/. Sans Internet, afficher une notice et ne pas permettre des opérations non synchronisées. Le worker ne met en cache ni réponses Auth/REST, ni écrans privés, ni données clients.

## Transition sans perte
L'ancien /manager/local/ ne présente plus le registre autonome dans ce candidat. Si une sauvegarde existe sur l'appareil, proposer son export brut (sans afficher les données personnelles) et un lien vers le Manager principal. Sinon rediriger vers le Manager. Ne jamais supprimer localStorage automatiquement. Le module existant Abonnements > Reprise des données demeure disponible et peut analyser le stockage local ou un fichier JSON. La reprise des périodes ne garantit pas la reprise des montants ou de toutes les métadonnées : rapprocher manuellement les éléments non repris et conserver l'archive originale. Les données restent à l'origine de production : un aperçu Vercel ou AI Studio n'accède pas à ce stockage.

Avant déploiement, exporter sur chaque appareil les anciennes sauvegardes. Les installations PWA anciennes doivent se reconnecter pour recevoir le worker de retrait ; tant qu'elles restent hors ligne, elles peuvent encore utiliser l'ancienne version en cache. Après validation et rapprochement, désinstaller l'ancienne PWA, installer JC Manager depuis /manager/ et retirer les artefacts legacy devenus inutiles. Garder le parseur et les tests de reprise de sauvegardes. Ne pas supprimer les données utilisateur.

## Recette
Les tests de l'ancien registre actif sont remplacés explicitement par une recette de retrait, d'export exact, de redirection et d'écran hors ligne ; la couverture de parsing et de migration V2 demeure. Tester l'upgrade depuis une installation legacy, les navigateurs mobiles, la récupération de données réelles sur l'appareil par le propriétaire et les contrôles de droits du Manager. Aucune modification SQL, aucune publication, aucune mise en production avant recette indépendante et validation des sauvegardes.
