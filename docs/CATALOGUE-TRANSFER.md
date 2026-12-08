# Transfert catalogue Manager → Store (V1, lecture seule)

La source du Store reste SERVICES_DATA. Aucun prix actif, état de disponibilité, compte, commande ou version publique n'est modifié par ce lot.

1. Dans Manager, préparer les tarifs groupés, vérifier les remises, figer une version privée puis ouvrir cette version depuis son historique.
2. Exporter le JSON depuis cette version archivée. L'export est refusé si la version ne concorde plus avec le catalogue compilé. Le fichier ne contient que l'ID de version, la devise, les 66 formules et leurs prix actuels/proposés. Conserver hors du dépôt public.
3. Sur la branche de validation, exécuter `node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/review-catalogue-transfer.mjs chemin.json` avec Node 22.12+ ou 24. Le script valide la couverture complète, les doublons, le catalogue de départ, les formules de remise, les montants et signale les packs touchés, les changements et les blocages commerciaux. Aucune écriture.
4. Comparer le fichier au candidat immuable côté Manager avant toute décision : le JSON local n'est pas signé et ne prouve pas l'approbation du propriétaire. Revue commerciale et des packs obligatoire. Ne pas publier un fichier exporté, ni modifier la source, Supabase ou la production sur la seule base de ce contrôle.

Étape suivante : définir un protocole d'activation versionné et atomique avec concurrence optimiste, validation commerciale serveur, historisation des tarifs actifs et restauration. Tant que ces garanties n'existent pas, aucun RPC de publication et aucune activation automatique.
