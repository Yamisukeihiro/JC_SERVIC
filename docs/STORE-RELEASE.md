# Checklist de lancement JC Store

- Catalogue : 26 références et 66 tarifs, source inchangée. Fiches partageables, FAQ prudente, informations commerciales, confidentialité, sitemap généré. Aucune promesse de délai, garantie, authenticité ou droit de revente non vérifiée n'est ajoutée. Le texte historique reste dans les données source pour revue interne ; la présentation publique utilise publicOffer/publicFaq.
- À valider par le propriétaire : plan exact ChatGPT Plus/Pro, comptes partagés et conditions des plateformes, éligibilité Canva Éducation/Équipe, capacité Google One (100/400 Go), droits IPTV, provenance et photos réelles des quatre accessoires, moyens de paiement et frais, conditions écrites de garantie/remboursement, identité juridique et coordonnées du responsable de traitement, mentions légales/CGV complètes. Les pages informatives ne remplacent pas cette validation.
- Vidéo publicitaire : reportée, explicitement non bloquante sur décision du propriétaire. Ne pas intégrer dans cette version. Ne pas utiliser de fausse photo d'accessoire.
- Avant fusion main : vérifier les tests métier, Chromium, audit npm, SEO, rendu mobile/desktop et thème sombre, lien WhatsApp, revue des actifs et conditions commerciales. Vérifier la conformité du forfait Vercel à l'exploitation commerciale et la séparation dev/prod. Aucune intégration de paiement ou synchronisation de stock n'est activée dans cette version.
- La branche validation/store-release-v1 ne déploie pas automatiquement. Après réussite CI, promouvoir vers refonte/jc-services-v2 ; ne pas fusionner main avant validation commerciale et visuelle. Réconcilier ensuite avec Manager sans écraser les migrations et le code Auth.

## Accès équipe
Lien discret « Espace équipe · JC Manager » dans les pieds de page de la boutique et des pages statiques, vers la prévisualisation Manager protégée. Aucun accès automatique, aucun changement de rôle, aucun paiement sur Store. Le lien est nofollow ; Manager reste noindex. Vercel indique que refonte/jc-services-v2 est actuellement assigné au domaine de production : préparer sur validation/store-editorial-v1, ne pas promouvoir sans autorisation et recette. Ne pas remplacer par un accès de production non autorisé.

## Version consolidée
Dans la branche validation/whatsapp-consolidation, les deux applications sont réunies. Le lien équipe est relatif (`/manager/`) et ouvre le Manager du même environnement. Configuration et contrôle d'accès restent obligatoires. La branche n'est pas déployée automatiquement ; aucun changement de production.
