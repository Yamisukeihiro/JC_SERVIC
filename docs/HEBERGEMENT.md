# Hébergement JC Store — décision à prendre
7 décembre 2026. La prévisualisation Vercel est validée, la production reste inchangée.

## A — Conserver Vercel
Hobby : usage personnel non commercial, non adapté à l'exploitation commerciale.
Pro : tarif public à partir de 20 USD/mois, hors dépassements et taxes éventuels. Contrôler facture, sièges, budget et limites avant souscription. Le forfait actuel de l'équipe Black clover n'est pas confirmé par les données accessibles. Vérification propriétaire : https://vercel.com/black-clover4/~/settings/billing
Sources : https://vercel.com/docs/plans/hobby ; https://vercel.com/pricing ; https://vercel.com/docs/plans/pro-plan

## B — Cloudflare Pages Free (candidat recommandé pour une vitrine statique à faible budget)
La documentation annonce des requêtes aux fichiers statiques gratuites et illimitées, et 500 déploiements/mois sur Free. Les conditions générales n'imposent pas l'interdiction générale de commerce de Vercel Hobby, mais imposent les droits de propriété intellectuelle, les restrictions d'usage et notamment l'interdiction de collecte de données de cartes sur les propriétés utilisant les services gratuits. Vérifier l'éligibilité et les conditions spécifiques applicables avant publication. Le Store ne collecte pas les cartes et ne traite pas les paiements sur site.
Sources : https://developers.cloudflare.com/pages/functions/pricing/ ; https://developers.cloudflare.com/pages/platform/limits/ ; https://www.cloudflare.com/terms/

Recette technique à effectuer après accord : connecter GitHub et créer un projet de test sans publication commerciale; branch refonte/jc-services-v2, Node 22, npm ci, npm run build, dist; porter les en-têtes de sécurité Vercel au format _headers; contrôler CSP, routes statiques, 404, canonicals/sitemap et URL de partage sur le domaine choisi. Exclure Manager de ce déploiement et ne pas exposer de données ni clés secrètes. Refaire tests Chromium sur l'URL réelle. Préparer plan de retour arrière. Si domaine différent, corriger métadonnées et QR/communication après décision. L'adresse vercel.app n'est pas transférable telle quelle vers Cloudflare.
Aucun compte, domaine, forfait ou déploiement Cloudflare n'a été créé; aucune dépense engagée. Ne pas changer la production tant que le forfait autorisé et les droits des offres restent non confirmés.

## Décision du propriétaire
Vercel Hobby gratuit est conservé pour le développement et la prévisualisation non commerciale. Migration Cloudflare abandonnée. Pas de changement de forfait, pas de frais. Le lancement commercial demeure bloqué tant qu'un hébergement autorisant cet usage n'est pas retenu. Ne pas contourner cette restriction.
