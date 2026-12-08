# Recette et lancement contrôlé de JC Manager

## Préconditions bloquantes
- Auth Supabase : désactiver l'inscription publique et les connexions anonymes ; vérifier que l’authentification e-mail/mot de passe est active. La double authentification n'est plus exigée par Manager. Créer/inviter l'utilisateur propriétaire depuis le tableau de bord, avec son adresse choisie. Ne jamais communiquer le mot de passe ou le secret TOTP dans le chat ou le dépôt.
- Après vérification de l'UUID du compte, enregistrer uniquement cet UUID dans jc_private.staff avec role='owner' et enabled=true (SQL Editor ou outil administrateur). Ne pas attribuer un rôle à un compte sur la seule foi d'un nom/email non vérifié.
- Utiliser la prévisualisation protégée /manager et le projet jc-services-dev uniquement. En production, ne pas utiliser ce projet de développement.
- Tester restauration/sauvegarde et confirmer conditions de revente, provenance, tarifs barrés, disponibilité, confidentialité et mentions légales avant ouverture.

## Recette authentifiée (données fictives en développement)
1. Connexion incorrecte : aucun tableau ni accès métier. Connexion valide par mot de passe : propriétaire habilité reconnu, indicateurs réels vides ; compte sans rôle refusé.
2. Créer un client de test, une commande Netflix 3 mois x2, vérifier le total serveur 17 100 FCFA. Confirmer. Une livraison avant règlement complet est refusée.
3. Enregistrer deux paiements manuels fictifs 10 000 + 7 100 FCFA avec références clairement marquées TEST. Vérifier rejet d'une référence dupliquée et du dépassement. Livrer, activer les deux unités avec dates d'échéance attendues. Ne déclencher aucun transfert financier.
4. Tester un compte opérateur, sans droit d'enregistrer un paiement ; un compte sans rôle, sans accès ; un compte désactivé, sans accès. Vérifier les erreurs REST et la révocation ; rafraîchir l'onglet et vérifier l'absence de session persistante.
5. Vérifier mobile, navigation, retour en arrière, erreurs réseau, soumissions multiples et données à jour. Ne pas effacer les paiements via l'interface : préparer un projet/jeu de données de test isolé et une stratégie de réinitialisation validée avant la recette réelle.
6. Documenter résultats et défauts. Ne pas promouvoir main tant que la recette, la séparation production/dev, les sauvegardes et les validations commerciales ne sont pas achevées.

## Modules ultérieurs
Catalogue centralisé avec révision publiée et contrôle de parité (26 offres/66 tarifs au départ), idempotence des créations, recherche et pagination indépendantes, gestion des remboursements, coûts fournisseurs et marges, espace client RLS par propriétaire de commande, intégration Mobile Money via prestataire autorisé et rappels avec consentement. Aucun accès fournisseur, paiement réel, inscription ouverte ni service payant n'est activé par cette recette.

## Recette automatisée sur instance temporaire

Le job `manager-auth` crée les identités de test sur le runner et applique les migrations versionnées à son Supabase local. Il teste les sessions Auth par mot de passe, les rôles, le cycle de commande, l’agrégat et la révocation via PostgREST. Le test Chromium reprend le parcours de connexion de Manager et adresse les requêtes au runner. Le projet hébergé reste réservé à la recette avec le propriétaire.

Vercel sert l’entrée privée sur `/manager` et `/manager/`. Les deux adresses doivent répondre en HTTP 200 avec `Cache-Control: no-store` et `X-Robots-Tag: noindex, nofollow`. La racine Store et ses fiches conservent leurs métadonnées publiques.

## Première connexion sur invitation

Le lien d’invitation Supabase doit renvoyer vers la route privée `/manager/` de la branche de prévisualisation Manager. Ouvrir d’abord cette prévisualisation avec un compte autorisé sur Vercel. Manager retire le fragment d’authentification de l’adresse, vérifie le compte invité auprès de Supabase et permet de choisir son mot de passe, puis demande une nouvelle connexion par e-mail et mot de passe. L’invitation ne crée aucun rôle métier. Un administrateur habilite le propriétaire après vérification de l’identité et de l’UUID du compte confirmé.
