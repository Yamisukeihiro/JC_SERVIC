# JC Services — architecture orientée WhatsApp
Décision de cadrage du 8 décembre 2026 : paiement organisé sur WhatsApp, plutôt que paiement web intégré. Hypothèse : le moyen de règlement effectif reste celui convenu entre JC Services et le client ; WhatsApp est le canal de discussion, pas une preuve de transfert. Aucun changement de prestataire, numéro, prix ou conditions de vente.
## Périmètre simplifié
- JC Store : catalogue public, choix de formules et panier de demande, message prérempli vers le WhatsApp officiel. Pas de compte client obligatoire, pas de collecte de paiement, pas de commande ferme automatique ni de collecte de justificatif sur le site.
- WhatsApp : canal principal de vente et support. Le client envoie lui-même sa demande. L'équipe confirme disponibilité, prix et modalités, puis vérifie le règlement auprès du prestataire. Aucune API WhatsApp Business, lecture de conversations, diffusion ou envoi automatique présumé.
- JC Manager : application privée unique pour CRM, commandes, encaissements vérifiés, abonnements, renouvellements, catalogue, journal et finance. Chaque commande reçoit une référence ; les prix et transitions restent contrôlés en base. Messages WhatsApp préremplis depuis la fiche, jamais envoyés sans action humaine.
- JC Finance : module interne de Manager (encaissements/solde existants ; coûts, dépenses, marges, rapprochement, rapports et exports à concevoir). Ne pas assimiler les encaissements au bénéfice. Pas d'application autonome requise pour la première version.
- JC Client : différé ; WhatsApp reste le canal d'assistance et renouvellement. Un portail de consultation facultatif pourra être évalué plus tard si le volume justifie son coût et ses obligations de confidentialité.
- JC Automation : module transversal futur (alertes internes, échéances, préparation de messages, rapports). L'envoi automatique WhatsApp et la vérification bancaire automatisée ne sont pas requis et ne sont pas activés. Toute future intégration doit être autorisée, consentie et compatible avec le forfait retenu.
## Flux opérationnel
1. Le prospect consulte Store et envoie un message préparé, ou contacte directement JC Services.
2. L'équipe confirme offre, durée, disponibilité et montant. Elle crée/retrouve le client et saisit une commande en attente dans Manager ; confirme après accord.
3. Le client paie par le moyen convenu sur WhatsApp. Une référence ou capture est un indice, non une preuve suffisante. Le propriétaire vérifie montant, destinataire et référence auprès du prestataire ; enregistre le règlement avec moyen réel, pas « WhatsApp » en tant que moyen fictif.
4. Le solde est calculé à partir des règlements vérifiés. La livraison reste bloquée tant que le total n'est pas réglé ; activation datée et renouvellement lié comme actuellement.
5. Suivi depuis la fiche commande/abonnement : préparer une confirmation, un rappel de solde ou un message de livraison, revoir le contenu et l'envoyer manuellement. Les messages n'incluent aucune clé, mot de passe, code OTP, référence bancaire ou numéro de compte. Référence de commande exacte et montant vérifié seulement.
## Priorités
A. Finir la recette de Manager : compte propriétaire habilité après vérification, parcours WhatsApp → commande → règlement → livraison → abonnement, tests d'accès et de refus, mobile.
B. Synchronisation catalogue Store/Manager : rapprochement exact, version privée puis publication contrôlée avec rollback ; ne pas ouvrir les écritures métier anonymes. Conserver la boutique actuelle et les 26/66 jusqu'à validation.
C. Finance interne : coûts fournisseurs, dépenses, marge et exports. Aucun montant inventé.
D. Alertes internes et modèles de renouvellement manuels, puis éventuelle automatisation consentie ; espace client facultatif différé.
## Recette et limites
- Tests unitaires des messages (téléphone E.164, état de commande, solde exact, absence de lien si données incomplètes ou commande annulée).
- Aucun message envoyé, transaction initiée, prestataire activé, prix modifié ou données personnelles nouvelles lors de cette refonte.
- Le Store actuel prépare déjà le message ; conserver le code éditorial de l'autre branche et ne pas écraser son travail. Le flux WhatsApp reste manuel : pas d'import automatique de chat ni synchronisation de statut.
- Prévisualisation Vercel protégée, Supabase dev, production main inchangée. Lancement commercial distinct, soumis aux droits et hébergement autorisé.
