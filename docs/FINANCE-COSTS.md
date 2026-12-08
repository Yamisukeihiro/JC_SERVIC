# JC Finance — coûts fournisseurs et marges, proposition V1

Les coûts sont affectés aux lignes de commandes livrées, à partir d'une dépense fournisseur déjà enregistrée et payée. Une facture peut financer plusieurs ventes ; le total affecté ne peut dépasser son montant. Le prix de vente est celui de la ligne historique, jamais le tarif actuel. Les corrections sont des révisions append-only (0 = retrait). Rejeu identique, conflits de révision et contrôle du propriétaire sont traités côté serveur.

Le rapport d'une ligne distingue le coût affecté et la marge brute confirmée. Tant que le propriétaire n'atteste pas avoir rattaché tous les coûts directs, aucune marge n'est calculée. Une nouvelle révision ou la neutralisation d'une dépense source invalide automatiquement l'attestation ; l'historique reste privé. Les ventes à coût réellement nul ne sont pas attestables dans cette V1 conservatrice. La marge brute ne représente pas un bénéfice comptable : frais indirects, remboursements, fiscalité et autres coûts restent à traiter.

Ce fichier SQL est une proposition testée dans une transaction sur la base jetable de la CI via le fixture manager.sql, puis annulée. Il ne se trouve pas dans migrations/ et n'est ni appliqué à Supabase hébergé ni exposé dans Manager. Le CLI Supabase n'est pas disponible dans l'environnement de rédaction ; générer la migration avec le CLI, vérifier l'identité du SQL, réaliser une recette PostgREST réelle, ajouter l'écran propriétaire et un rapport consolidé avant intégration. Aucun coût réel ni commande n'est ajouté.

Les trois opérations sont accessibles uniquement aux propriétaires via les wrappers contrôlés. Teste les refus anonymes/opérateur, vente non livrée, dépense non fournisseur, dépassement, idempotence, conflit, attestation périmée, neutralisation et absence d'accès direct.

## Interface V1

Vue propriétaire Finance → Coûts et marges. Commandes livrées paginées, lignes de vente, choix d'une dépense fournisseur dans le journal par période et page, affectation révisable, confirmation explicite des coûts complets, affichage de la marge uniquement si confirmée. Les révisions existantes peuvent être retirées (0), y compris après neutralisation. Pour augmenter une ancienne affectation, retrouvez la dépense dans sa période. Le serveur conserve le contrôle définitif du montant et des conflits. Tests TypeScript et Chromium avec proposition chargée exclusivement dans la base locale jetable Auth, puis test d'allocation, confirmation, correction et refus de lecture opérateur/anonyme. Le schéma distant et la production restent inchangés ; l'interface de validation signalera l'indisponibilité du rapport si la proposition n'a pas été migrée.

## Rentabilité V1

Rapport propriétaire par période de création UTC des commandes livrées au moment de la lecture (cohorte, et non date d'encaissement ou de livraison). Les coûts sont ceux confirmés au moment du rapport. Le RPC stable effectue une lecture cohérente, limitée à 3 000 lignes de vente et 366 jours ; au-delà, il refuse et demande de réduire la période. Groupement par identifiant produit, nom historique déterministe, prix de vente historiques. Les agrégats exposent toutes les ventes livrées, le nombre de lignes couvertes, le chiffre d'affaires couvert, ses coûts directs et sa marge. La marge globale n'est fournie que si toutes les lignes sont attestées ; une période vide n'a pas de marge. Les données du CSV sont recalculées au téléchargement, avec neutralisation des formules textuelles et revalidation du rôle propriétaire. Aucun rapport ne constitue une clôture comptable ni une mesure de bénéfice. Tests SQL, API, navigateur et validation des agrégats. La proposition reste hors migrations et n'est pas appliquée à la base hébergée.

## Migration

Le SQL Finance est installé sur le projet de développement dans la migration 20261208172049_finance_costs_and_automation_queue. Les tests de rapport vide et de refus des accès non habilités ont été exécutés sur la base distante. Aucun coût réel créé.
