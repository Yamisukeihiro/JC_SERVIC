# Préparation d'une version tarifaire Store et restauration (V1)

Après export d'une version privée Manager, exécuter sur la branche de validation :
```sh
node --experimental-strip-types --disable-warning=ExperimentalWarning scripts/prepare-catalogue-release.mjs transfert.json > plan-prive.json
```

Le script ne publie et ne modifie rien. Il contrôle les 66 formules et les 26 références du fichier source exact, refuse les prix comparatifs devenus incohérents et construit une transformation des seuls prix de base. Les empreintes SHA-256 avant/après et les modifications inverses permettent de vérifier un retour byte pour byte. Le plan liste les packs concernés et tous les blocages commerciaux. Conserver le transfert et le plan hors du dépôt public ; ni l'un ni l'autre ne constitue une autorisation.

## Frontière de sécurité et suite

Le Store reste compilé depuis le fichier statique. Une transaction PostgreSQL ne peut pas garantir à elle seule une publication atomique simultanée avec Vercel. Ne pas appliquer le plan directement en production, ni activer les tarifs Manager avant une recette de coordination. Préparer un contrat versionné de lecture publique des tarifs, un historique immuable et un pointeur actif unique côté base, avec contrôle des permissions, concurrence, disponibilité, packs et revue commerciale. Faire consommer le même instantané par les surfaces Store (fiches, panier, WhatsApp) et Manager, ou conserver un protocole de bascule contrôlée qui signale explicitement les divergences. Tester restauration et anciennes commandes sans modifier leurs montants historiques. Ne pas contourner les blocages du registre commercial. Aucun RPC d'activation ni changement de schéma dans ce lot.
