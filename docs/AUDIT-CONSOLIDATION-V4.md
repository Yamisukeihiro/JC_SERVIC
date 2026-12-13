# Rapport Gemini — source de référence, non recette indépendante

Rapport historique du dépôt expérimental, commit cce0425. Les résultats annoncés ne valent pas validation de la branche d’intégration ni mise en production.

# Audit initial et consolidation V4 — JC Services

## 1. Classification des fonctionnalités (état vérifié)

| Fonctionnalité | État exact | Constat concret |
| --- | --- | --- |
| **JC Store — Catalogue public (26 offres, 66 tarifs)** | Entièrement opérationnelle et testée | 26 offres et 66 formules intactes, filtres/recherche/comparaison/fiches partageables validés par tests unitaires et navigateur. |
| **JC Store — Promotions publiques** | Entièrement opérationnelle et testée | Synchronisation Supabase lorsqu'elle est configurée, repli propre sans faux prix sinon. |
| **JC Store — Panier & commande WhatsApp** | Entièrement opérationnelle et testée | Préparation du message prérempli, zéro création automatique de commande ou d'abonnement fictif. |
| **JC Store — Tunnel Mobile Money manuel assisté** | Dépendante d'une configuration externe | Fonctionne bout en bout via RPC Supabase (`jc_start_direct_payment`, `jc_payment_link_status`, `jc_submit_payment_proof`). La capture/référence ne valide jamais un paiement sans vérification humaine dans Manager. |
| **JC Store — Logo initial adapté V4, favicon & PWA (`/?identite=1`)** | Entièrement opérationnelle et testée | Tracé original (`jc-services.webp`) vectorisé fidèlement en SVG (`jc-services.svg`, `favicon.svg`, `manager/icon.svg`, icônes PWA PNG) dans la palette Forêt, Or ambré, Émeraude et Ivoire, avec 2 déclinaisons téléchargeables. |
| **JC Store — FAQ & délais configurables** | Entièrement opérationnelle et testée | 7 questions essentielles avec règle explicite : le délai commence après vérification du paiement (`15 à 30 min` / `jusqu'à 72h`, configurables dans `publicFaq.ts`). |
| **JC Store — Analytics Umami** | Dépendante d'une configuration externe | Connecteur prêt, opt-in (`VITE_UMAMI_ENABLED`, `VITE_UMAMI_WEBSITE_ID`, `VITE_UMAMI_SCRIPT_URL`), isolé en local et sur `/manager`, zéro PII, zéro chiffre fictif. Inactif tant que non configuré. |
| **JC Manager — Authentification & accès propriétaire** | Dépendante d'une configuration externe | Auth Supabase + RPC `jc_my_role`, politiques RLS, `noindex, nofollow`, fermeture propre quand Supabase n'est pas configuré. |
| **JC Manager — Logique métier (demandes / achats / abonnements)** | Entièrement opérationnelle et testée | Séparation stricte des 5 natures de produits, 14 états commerciaux, statuts commande/paiement/livraison/abonnement, et préservation des jours acquis au renouvellement. |
| **JC Manager — Tableau de bord, navigation 5 espaces & « Nouvel enregistrement »** | Entièrement opérationnelle et testée | Cockpit quotidien (demandes à traiter, abonnements actifs, expirations sous 7 jours, encaissements vérifiés, justificatifs), barre mobile 5 espaces (Accueil, Clients, Ventes, Abonnements, Plus) et action rapide « Nouvel enregistrement ». |
| **JC Manager — Abonnements V2 & renouvellements** | Dépendante d'une configuration externe | Registre synchronisé Supabase Web + Mobile (PWA unifiée), sans version locale indépendante. |
| **JC Manager — Historique de sécurité (`ManagerAudit`)** | Entièrement opérationnelle et testée | Retiré de la navigation quotidienne ; consultable à la demande dans `Paramètres` (chargement différé, formulations humanisées, lecture seule, table `jc_audit` intacte). |
| **JC Manager — Finance avancée / Priorités V1** | Masquée de la navigation quotidienne | Modules techniques préservés dans le dépôt sans encombrer le quotidien ; aucune marge inventée sans coût réel. |
| **Passerelle Mobile Money automatisée** | Non implémentée | Non activée conformément au cadrage ; flux manuel assisté conservé. |
| **Agent IA WhatsApp & Cron automatisés** | Non implémentée (étude technique prête) | Nécessite API WhatsApp Business Cloud, clés serveur et planificateur externe (voir `ETUDE-AGENT-IA-WHATSAPP-CRON.md`). |

## 2. Audit du parcours de paiement

1. **Transfert Mobile Money manuel assisté (actif)** : Wave, Orange Money, Moov Money, MTN MoMo. Le client transfère depuis son application officielle vers le numéro affiché (boutons de copie rapide pour le numéro, le montant et la référence), puis dépose sa référence et sa capture (PNG/JPEG ≤ 512 Ko, prévisualisée localement).
2. **Dépôt de justificatif ≠ paiement vérifié** : `jc_submit_payment_proof` enregistre la preuve pour contrôle propriétaire dans JC Manager (`Justificatifs`), sans jamais marquer la commande comme payée ni créer d'abonnement actif.
3. **Vérification effective** : seul le propriétaire authentifié valide le règlement après constatation réelle du crédit opérateur.
4. **Évolution future** : l'architecture basée sur `jc_payment_links` + `jc_payments` permet d'ajouter ultérieurement un webhook de passerelle agréée (CinetPay, FedaPay, PayDunya ou agrégateur officiel) derrière une Edge Function Supabase signée, sans changer le modèle de données.

## 3. Audit du moteur analytique (Umami + Supabase)

- **Provenance** : Umami mesure uniquement la fréquentation publique (pages, référents, interactions anonymes) ; Supabase détient exclusivement les données commerciales réelles (clients, commandes, paiements vérifiés, abonnements).
- **Visiteur unique / visite / consultation** : Umami calcule un visiteur sans cookies à partir d'un hachage quotidien rotatif côté serveur (IP + User-Agent + sel journalier). Une **consultation** = 1 page vue ; une **visite** = 1 session de navigation ; un **visiteur** = 1 personne estimée sur la période.
- **Événements suivis côté boutique** : `view_catalogue`, `view_offer`, `select_plan`, `add_to_cart`, `start_direct_payment`, `open_whatsapp_order`, `open_whatsapp_contact` (sur l'ensemble des points de contact Store), `submit_payment_proof` (avec déduplication anti-double clic de 1,2 s et liste blanche stricte sans aucune PII).
- **Limites d'attribution** : Umami étant anonyme et sans cookies, un visiteur Umami n'est pas relié nominativement à un client WhatsApp dans Supabase. `conversionMetrics.ts` bloque volontairement tout taux de conversion global non attribuable (« Données indisponibles ») afin d'éviter des ratios trompeurs.

## 4. Audit Supabase, sécurité, performance et import Google AI Studio

- **Compatibilité AI Studio** : l'environnement sandbox n'inclut pas de dossier `.git` ni les variables secrètes de production Supabase ; aucune protection RLS ni politique de sécurité n'a été affaiblie pour faire fonctionner l'aperçu.
- **Hygiène client & thème** : le client Supabase public anonyme est mutualisé sans minuterie `autoRefreshToken`, éliminant les instances `GoTrueClient` dupliquées côté boutique ; `store-theme.js` applique le mode clair/sombre avant hydratation sur JC Store, JC Manager et les 33 pages statiques (zéro flash lumineux, zéro script inline).
- **Headers, CSP & protection de branche (`vercel.json`)** : `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow` + `Cache-Control: no-store` sur `/manager/:path*`, CSP restreinte à `'self'`, Supabase et Umami uniquement, et déploiement automatique désactivé sur `reedition/v4`.
- **Aucune migration SQL de production appliquée** : le schéma Supabase existant reste intact.
