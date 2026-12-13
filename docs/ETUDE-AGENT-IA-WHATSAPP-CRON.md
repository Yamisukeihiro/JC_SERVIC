# Étude technique — Futur Agent IA WhatsApp et automatisations Cron

> **Statut actuel : étude de faisabilité et points d'intégration préparés — NON ACTIVÉ.**
> Aucune API WhatsApp Business, aucun bot actif et aucune tâche Cron hébergée ne sont activés en production sans vos clés, autorisations et validation explicite.

---

## 1. Architecture cible — Agent IA WhatsApp

```
Client WhatsApp
   │
   ▼
WhatsApp Business Cloud API (Meta)
   │  (Webhook signé HMAC-SHA256)
   ▼
Supabase Edge Function (Passerelle sécurisée)
   ├── Lecture seule du catalogue validé (`jc_products`, `jc_prices`, promos actives)
   ├── Lecture contrôlée du statut d'une commande / échéance par téléphone vérifié
   ├── Modèle IA (réponses FAQ, orientation catalogue, pré-qualification prospect)
   └── Création uniquement de brouillons / demandes (`status = 'pending'`)
          │
          ▼
     JC Manager (Validation humaine obligatoire)
          ├── Vérification manuelle du paiement Mobile Money
          ├── Activation réelle de l'abonnement
          └── Gestion des litiges / remboursements
```

### Garde-fous stricts (non négociables)
1. **Zéro tarif ou stock inventé** : l'agent lit exclusivement les tarifs actifs de Supabase (ou renvoie vers le propriétaire en cas d'absence).
2. **Zéro validation financière autonome** : l'agent ne peut appeler ni `jc_record_payment`, ni `jc_verify_payment_proof`, ni `jc_activate_subscription`. Une capture envoyée sur WhatsApp est uniquement rattachée à une demande « En attente de vérification ».
3. **Zéro donnée confidentielle** : aucun mot de passe, code PIN/OTP, identifiant client tiers ou solde d'un autre client n'est accessible à l'agent.
4. **Escalade humaine immédiate** : tout paiement reçu, demande de remboursement, réclamation ou doute technique transfère la conversation au propriétaire dans WhatsApp / JC Manager.

### Prérequis externes avant activation
- Compte **Meta Business vérifié** + numéro dédié **WhatsApp Business Cloud API** (templates approuvés par Meta pour les messages sortants hors fenêtre 24h).
- Clé API du modèle IA hébergée uniquement en variable secrète serveur (Supabase Edge Function Secrets).
- Validation explicite de votre budget mensuel (coûts de conversations Meta + appels IA).

---

## 2. Architecture cible — Cron et rappels (`Africa/Ouagadougou`)

### Fuseau horaire & fenêtres
- Fuseau officiel : **`Africa/Ouagadougou` (UTC+0, sans changement d'heure)**.
- Exécution quotidienne recommandée : **08h00 `Africa/Ouagadougou`** (1 seule exécution/jour).

### Tâches planifiables (2 niveaux strictement séparés)
1. **Rappels internes Manager (prioritaire, zéro coût externe)** :
   - Recalcul des abonnements arrivant à échéance à **J-7**, **J-3**, **J-1** et **J0**.
   - Résumé quotidien privé pour le propriétaire (e-mail ou notification interne Manager) listant les demandes en attente et les renouvellements du jour.
2. **Messages sortants aux clients (ultérieur, uniquement avec consentement + template Meta)** :
   - Jamais activé par défaut ; exige le consentement explicite du client et un template WhatsApp approuvé.

### Protection anti-doublon (idempotence)
Chaque tâche planifiée utilise une clé d'idempotence unique stockée en base (ex. table dédiée future `jc_reminder_runs` avec contrainte `UNIQUE(subscription_id, milestone_code, period_end_date)` — ex. `J-3:2026-06-25`), empêchant toute double exécution ou relance répétitive si le Cron est relancé.

### Point de migration SQL futur (non appliqué)
Si vous décidez ultérieurement d'activer les rappels planifiés via `pg_cron` Supabase ou Vercel Cron :
- Préparer une migration SQL dédiée (`jc_reminder_runs` + RLS propriétaire uniquement).
- Tester en environnement de développement avant toute application sur la production.
