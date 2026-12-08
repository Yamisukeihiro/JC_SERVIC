# JC Manager V2 — Plan d'implémentation écran par écran

## Périmètre et état de départ
Objectif propriétaire : repenser entièrement l'interface, l'accès, la couverture fonctionnelle et la simplicité quotidienne. Refonte incrémentale, pas de reconstruction de la sécurité ni de la base.
Base de travail b2e9395 sur validation/manager-catalogue-reconciliation : navigation dédiée, connexion retravaillée, premiers états vides ; recette de ces changements non encore entièrement terminée au dernier contrôle. Dernière prévisualisation READY vérifiée : 8b627a4 sur preview/manager-v1 (les quatre jobs CI réussis). Supabase dev iuhepuyfkplgznrqmxyn : cinq migrations appliquées, 26 références / 66 formules, aucun écart avec le catalogue source, aucun utilisateur/staff au dernier contrôle. Production main 359aea7 inchangée. Ne pas modifier la branche de l'autre conversation sans comparaison et recette.
Préserver les prix, RLS, rôle owner/operator, MFA AAL2, schéma privé non exposé, sessions non persistantes, audit et snapshots. Vercel Hobby/Supabase Free : développement non commercial, aucune dépense. Aucun déploiement public, activation commerciale ou modification de tarif implicite.

## Design system
Bleu nuit #101331, indigo #252858, ambre #FFB536, fond #F4F5F8, surfaces #FFFFFF, états succès/attention/erreur avec texte explicite. Typographie système existante, échelle d'espacement 4/8/12/16/24/32, rayons 8/12, contraste WCAG AA à tester, focus clavier, cibles tactiles d'au moins 44 px pour actions principales, réduction des animations. Sidebar desktop, menu compact mobile ; breadcrumb, titre, action principale, filtres, états chargement/vide/erreur distincts. Pas de fausses données, pas de graphiques décoratifs. Navigation accessible, URL internes partageables sans identifiant sensible, état de filtres sans PII en stockage. Ne pas afficher les détails techniques au premier niveau.

## Écrans et critères d'acceptation
| Écran | Interface et actions | Existant à réutiliser | À implémenter / critère de recette |
|---|---|---|---|
| Connexion | E-mail, mot de passe, afficher/masquer, première connexion, aide, récupération | ManagerApp, ManagerInvitation, MFA TOTP | Vérifier configuration Auth hébergée, inscription libre/anonymous désactivées, invitation et reset dédiés, erreurs compréhensibles et non révélatrices, code TOTP, retour connexion, déconnexion. Aucun accès sans rôle + AAL2. Valider réellement l'owner sans transmettre de secrets. |
| Tableau de bord | KPIs réels, tâches prioritaires, actions rapides, échéances, activité | jc_dashboard_summary / agrégats existants (vérifier nom exact dans client.ts) | Agrégats SQL UTC jour/semaine/mois, commandes à traiter, reste dû, expirations 7 jours, activité récente autorisée. Compter distinctement 0 et indisponible, aucun faux indicateur. Chaque raccourci ouvre la bonne vue. |
| Clients | Liste paginée, recherche nom/téléphone, création, fiche client | jc_create_customer, jc_customers | Requête serveur paginée et recherche contrôlée; fiche regroupant commandes/abonnements liés, WhatsApp sur clic explicite, notes internes seulement après migration et revue privacy. Éviter PII dans URL, logs et stockage local. Accès restreint. |
| Commandes | Liste filtrée par statut/date, assistant de création, détail, historique, actions contextuelles | jc_create_order, jc_set_order_status, prix serveur, jc_order_items | Recherche client et offres indépendante de la page, lignes/totaux indicatifs immédiatement, récapitulatif et confirmation, idempotence des mutations, transitions serveur inchangées. Impossible de livrer une commande non intégralement réglée. Pas de statut brouillon persistant sans migration. |
| Règlements | Tableau vérifié, détail commande, montant reçu/restant, moyen, référence, période | jc_record_payment et jc_payments | Pagination indépendante, agrégats exacts, action owner/AAL2 depuis commande, paiement partiel et solde, pas de double référence ni dépassement, aucune collecte ou débit automatique. Les opérateurs ne peuvent pas enregistrer un règlement. |
| Abonnements | À renouveler, actifs, expirés ; liste et fiche client/produit | jc_activate_subscription, jc_subscriptions | Jointures serveur, échéances UTC, filtres, activation des unités livrées éligibles, renouvellement par nouvelle commande liée (migration à concevoir), pas de suspension/activation arbitraire. |
| Catalogue | Trois vues : actif, brouillons, versions ; recherche, comparaison | ManagerCatalogue, ManagerPriceDrafts, ManagerCatalogueCandidates | Edition cohérente de toutes durées, vue avant/après et historique, clarté disponibilité/revue commerciale, refus serveur d'incohérences, pas de publication automatique. Préparer contrat de synchronisation versionné Store/Manager et rollback avant activation. |
| Activité | Journal chronologique filtrable, libellés métier, détail de référence | jc_audit (owner seulement) | Lecture paginée owner/AAL2, timestamps et actions réelles, aucune exposition de secrets ou PII ; journal immuable côté client. Pour opérateur, navigation masquée, accès serveur refusé. |
| Paramètres | Profil et rôle, sécurité, session, statut infrastructure | Auth Supabase et contrôle rôle existants | Afficher rôle et état de session, aide MFA/reset et déconnexion, configuration en lecture seule initialement. Administration des rôles depuis Dashboard propriétaire tant que RPC audité absent. Ne pas permettre de s'auto-promouvoir. |

## Parcours prioritaires
1. Première connexion : invitation → mot de passe → MFA → contrôle staff → tableau de bord. Connexion récurrente : e-mail / mot de passe → TOTP → espace autorisé. Récupération par lien officiel à usage limité, pas de contournement MFA.
2. Vente : sélectionner ou créer un client → créer commande → confirmer → enregistrer paiement vérifié depuis commande (owner) → livrer une fois soldée → activer les abonnements éligibles.
3. Échéances : ouvrir les échéances 7 jours → consulter client et offre → préparer une nouvelle commande de renouvellement, envoyer un message uniquement sur action explicite.
4. Tarifs : sélectionner offre → saisir base proposée → calculer les formules selon règles existantes → enregistrer les révisions cohérentes → examiner la version candidate. Ne jamais modifier automatiquement les tarifs actifs.

## Implémentation par lots
- Lot 1 : terminer et tester le shell b2e9395, gestion d'accès hébergée, navigation et aide de connexion. Réinitialisation de mot de passe et MFA testés avec comptes jetables puis owner réel. La configuration Auth réelle reste manuelle si le connecteur ne la prend pas en charge.
- Lot 2 : dashboard orienté tâches et actions, navigation profonde, états vides et tests desktop/mobile.
- Lot 3 : CRM, commandes et règlements ; requêtes paginées par module, recherche serveur, fiches détaillées, idempotence et contrôle concurrence. Pas de pagination partagée ni de listes liées tronquées. Priorité : exactitude des soldes et transitions.
- Lot 4 : abonnements et renouvellements; liens et échéances fiables. Aucun envoi automatique de message sans consentement.
- Lot 5 : catalogue en trois sous-vues, édition groupée, rapprochement et versions. Définir le contrat de synchronisation et rollback; publication seulement après contrôles commerciaux et hébergement autorisé. Aucune modification des prix actifs pendant les tests.
- Lot 6 : activité, paramètres, recette finale, documentation et passation. Finance avancée, coûts/marges, espace client et automatisation hors périmètre V2 initial.

## Définition de terminé
- Tests unitaires, compilation/build, audit dépendances, PostgreSQL, Auth/MFA/RLS et navigateur (320/390/768/1440 px). Tester chemins heureux et refus, échec réseau, expiration de session, rôle révoqué, répétition des requêtes, concurrence, pagination et absence de débordement. Tests avec données fictives sur base jetable seulement.
- Recette utilisateur sur prévisualisation protégée (ne pas désactiver Vercel SSO pour les tests). Compte propriétaire vérifié, aucune clé secrète, QR TOTP ou mot de passe partagé. Aucune donnée client réelle.
- Revue visuelle humaine sur ordinateur et smartphone, pas seulement des tests de rendu. Captures des écrans avec données de test, revue du parcours de vente complet.
- Comparaison exacte des 26 références et 66 prix avec la base; contrôle sécurité Supabase; migration additive testée, rollback documenté. Ne jamais appliquer le fixture CI à la base hébergée.
- Branches : développer sur validation/manager-catalogue-reconciliation, préserver main et validation/store-manager-integration; fast-forward preview/manager-v1 uniquement après CI réussie et compatibilité migrations. Documenter chaque décision dans PASSATION-CONVERSATIONS.md.
- Le lancement commercial reste distinct de la recette technique; droits, justificatifs, CGV définitives, Google One chiffré et hébergement autorisé ne sont pas acquis. 

## Priorité immédiate
Vérifier les quatre jobs CI de b2e9395, corriger tout échec puis déployer la nouvelle interface en preview. Configurer l'accès propriétaire réellement. Ensuite livrer le lot 2, puis la gestion métier par flux (lot 3). Ne pas lancer plusieurs refontes concurrentes ni qualifier Manager V2 de terminé avant recette réelle.

## Révision de la décision d'accès — 8 décembre 2026
Demande explicite du propriétaire : supprimer la double authentification. Cette décision remplace les exigences MFA/AAL2 des sections précédentes : connexion e-mail/mot de passe et compte staff activé, AAL1 ou AAL2 non anonyme, invitation et récupération conservées, pas d'inscription publique. La sécurité des rôles, RLS, restrictions de production et protections Vercel restent inchangées. Tester les refus et la révocation avec une session AAL1. Mot de passe unique et robuste recommandé.

## Recentrage du périmètre — ventes via WhatsApp
Voir `ARCHITECTURE-WHATSAPP.md`. Le canal WhatsApp est central, le règlement reste vérifié chez le prestataire. Manager concentre CRM, ventes, finance et suivi ; portail client facultatif différé. Aucun checkout bancaire intégré, aucun envoi automatique prévu dans la recette V2.
