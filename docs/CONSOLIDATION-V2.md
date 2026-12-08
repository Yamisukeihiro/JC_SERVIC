# Consolidation V2 — recette commune

Parents : paiement direct et accès propriétaire mémorisé (c993026a1855d5c9231445634c6f4d415a3c3702), Finance coûts/rentabilité (feb562e9779c4a79a161271a1b9bcdbd0c10b150), Automation priorités (e279f3b32e6200906f2aff2ce0bb20aa01c9f63d). Produits et tarifs préservés. Conflits résolus dans l'espace Manager, les fixtures SQL, les tests Auth/Chromium et Finance navigateur, la configuration Vercel. Aucune promotion automatique.

Les comptes de réception privés sont désactivés et le verrou propriétaire est actif. Finance et Priorités sont migrés sur le projet de développement sous la version 20261208172049. Le module paiement est installé dans 20261208175413_direct_payment_proofs, verrou global fermé. La recette consolidée de feb83a0 a réussi les quatre jobs, dont Auth/Chromium. Les tests SQL exécutent Finance avant Automation et paiement, puis vérifient le verrou propriétaire. La recette Auth utilise explicitement le mode équipe local avant de vérifier les refus opérateur et second propriétaire. Les tests navigateur incluent le rechargement de session, les exports et marges, les priorités et le dépôt de justificatif.

Avant ouverture publique : validation intégrée, migrations, sécurité et rétention des preuves, autorisations commerciales et conditions de vente. Aucun numéro réel dans Git. Ne pas activer les comptes de réception avant recette.

La V3 réunit la livraison mobile de production et le module distant. Le suivi local offre maintenant un export ICS à J-3 et un brouillon WhatsApp (aucune notification automatique depuis le site). Les droits de revente, la validation du stock, les conditions définitives, l'hébergement commercial et la sécurité avant ouverture des paiements restent des critères de lancement distincts.
