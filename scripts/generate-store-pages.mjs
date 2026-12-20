import {mkdirSync,writeFileSync} from 'node:fs';
import {createPublicCatalogue} from '../src/domain/publicCatalogue.ts';
import {join} from 'node:path';
import {SERVICES_DATA,formatFCFA} from '../src/data/services.ts';
import {guides,guidePath} from '../src/data/guides.ts';
import {BUSINESS,whatsappUrl} from '../src/config/business.ts';
import {whatsappOnly,googleOneMessage,durationOptions,unitPriceFor} from '../src/domain/catalogue.ts';
import {publicOffer,offerPath,offerEntry} from '../src/domain/publicOffer.ts';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const url=path=>new URL(path,BUSINESS.siteUrl).href;
const links=[];
// Configured production serves current prices from the app, never stale compiled amounts.
const liveCatalogue=Boolean(process.env.VITE_SUPABASE_URL&&process.env.VITE_SUPABASE_PUBLISHABLE_KEY);
function page(path,title,description,body,livePath){
 if(liveCatalogue&&livePath){body='<h1>Consultez le catalogue actualisé</h1><p>Les formules et tarifs sont vérifiés en ligne.</p><a class="primary" href="'+esc(livePath)+'">Ouvrir la boutique</a>';description='Consultez les formules et tarifs actualisés de JC Services.';}
 const canonical=url(path);const dir=join('dist',path.slice(1));mkdirSync(dir,{recursive:true});links.push(canonical);
 writeFileSync(join(dir,'index.html'),`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${liveCatalogue&&livePath?`<meta http-equiv="refresh" content="0;url=${esc(livePath)}">`:``}<title>${esc(title)} | JC Services</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(canonical)}"><meta property="og:title" content="${esc(title)} | JC Services"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="${esc(url('/editorial/formules.webp'))}"><meta property="og:type" content="website"><meta property="og:locale" content="fr_BF"><meta name="twitter:card" content="summary"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><script src="/store-theme.js"></script><link rel="stylesheet" href="/store-pages.css"></head><body><a class="skip" href="#contenu">Aller au contenu</a><header><a href="/"><img src="/brands/jc-services.svg" width="48" height="48" alt=""> <strong>JC Store.</strong></a><nav aria-label="Navigation principale"><a href="/#catalogue">Catalogue</a></nav></header><main id="contenu">${body}</main><footer><a href="/guides/">Guides pratiques</a><a href="/offres/">Toutes les offres</a><a href="/informations/">Informations commerciales</a><a href="/confidentialite/">Confidentialité</a><a href="${esc(BUSINESS.managerUrl)}" rel="nofollow noreferrer">Espace équipe · JC Manager</a><a href="/manager/" rel="nofollow noreferrer">JC Manager · application mobile</a></footer></body></html>`);
}
for(const s of SERVICES_DATA){
 const copy=publicOffer(s);
 if(whatsappOnly(s)){
  page(offerPath(s.id),s.name,s.description,`<nav><a href="/">Accueil</a> / <a href="/offres/">Catalogue</a></nav><article><h1>${esc(s.name)}</h1><p>${esc(s.description)}</p><a class="primary" href="${esc(whatsappUrl(googleOneMessage))}">Choisir sur WhatsApp</a></article>`);
  continue;
 }
 page(offerPath(s.id),s.name,copy.description,`<nav aria-label="Fil d’Ariane"><a href="/">Accueil</a> / <a href="/offres/">Catalogue</a></nav><article><p class="eyebrow">${esc(copy.type)}</p><h1>${esc(s.name)}</h1><p>${esc(copy.description)}</p><p class="price">${esc(formatFCFA(s.basePrice))} <small>/ ${esc(s.duration)}</small></p><h2>Formules et montants indicatifs</h2><div class="options">${durationOptions(s).map(o=>`<a class="option" href="${esc(offerEntry(s.id,o.label))}"><span>${esc(o.label)}</span><strong>${esc(formatFCFA(unitPriceFor(s,o)))}</strong><span>Choisir →</span></a>`).join('')}</div><h2>Informations à vérifier</h2><ul>${copy.details.map(point=>`<li>${esc(point)}</li>`).join('')}</ul><p class="note"><strong>Revue commerciale : ${esc(copy.commercialStatus)}.</strong> Confirmez la formule, la disponibilité, le montant final et les délais avec JC Services sur WhatsApp.</p><a class="primary" href="${esc(offerEntry(s.id))}">Ouvrir dans la boutique</a> <a class="secondary" href="${esc(whatsappUrl('Bonjour JC Services, je souhaite des renseignements sur '+s.name+'. Merci de confirmer les modalités.'))}" target="_blank" rel="noopener noreferrer">Demander sur WhatsApp</a></article>`,offerEntry(s.id));
}
page('/offres/','Toutes les offres','Les 26 références du catalogue JC Services.',`<h1>Le catalogue JC Services</h1><p>26 références. Prix indicatifs en FCFA. Sélectionnez une fiche à partager.</p><div class="listing">${SERVICES_DATA.map(s=>`<a class="option" href="${esc(offerPath(s.id))}"><span>${esc(s.name)}</span>${whatsappOnly(s)?'<strong>Sur WhatsApp</strong>':`<strong>${esc(formatFCFA(s.basePrice))}</strong><small>${esc(s.duration)}</small>`}</a>`).join('')}</div>`,'/?catalogue=tout#catalogue');
page('/informations/','Informations commerciales','Modalités de demande et de confirmation des offres JC Services.',`<h1>Informations commerciales</h1><p>JC Services · Vos plateformes, votre univers.</p><h2>Demandes et tarifs</h2><p>Choisissez une formule et envoyez le récapitulatif du panier sur WhatsApp. Les prix sont indicatifs en FCFA. JC Services vous confirme la disponibilité, le montant final, les frais éventuels et les délais dans la discussion. Demandez les conditions de garantie et de remboursement avant de confirmer votre commande.</p><h2>Confirmation sur WhatsApp</h2><p>Seule votre discussion avec JC Services permet de finaliser la commande. Aucun règlement ne se fait sur le site. Ne partagez jamais vos codes secrets.</p><h2>Marques et accès</h2><p>Les marques appartiennent à leurs titulaires. Aucun partenariat officiel n’est revendiqué. Demandez les conditions d’utilisation, l’éligibilité et les droits de commercialisation applicables. Pour les accessoires, demandez des photos réelles et une confirmation de provenance.</p><h2>Contact</h2><p><a href="${esc(whatsappUrl('Bonjour JC Services, je souhaite confirmer les conditions de mon offre.'))}" target="_blank" rel="noopener noreferrer">${esc(BUSINESS.whatsappDisplay)} — WhatsApp</a></p><p class="note">Cette page décrit le fonctionnement actuel de la boutique. Elle ne remplace pas des conditions générales de vente ni des mentions légales complètes, qui restent à valider.</p>`);
page('/confidentialite/','Confidentialité et données','Informations sur le stockage local et les demandes WhatsApp.',`<h1>Confidentialité et données</h1><h2>Dans la boutique</h2><p>Le panier, le thème, les favoris et les fiches récemment consultées sont conservés dans le stockage local de votre navigateur. La boutique prépare un message avec les offres, les quantités et le total indicatif. Les demandes et renouvellements se traitent ensuite sur WhatsApp. JC Services utilise un registre privé pour suivre les clients, leurs abonnements et les échéances.</p><h2>Services externes</h2><p>L’ouverture de WhatsApp transmet le message préparé à ce service. Vous pouvez le modifier ou renoncer à l’envoyer. L’hébergeur peut traiter des données techniques de connexion selon ses propres conditions.</p><h2>Vos choix</h2><p>Vous pouvez vider le panier, effacer vos favoris et votre historique, ou supprimer les données du site via les paramètres du navigateur. Ne saisissez aucun mot de passe, code PIN ou code de validation. Pour une demande concernant vos données, contactez <a href="${esc(whatsappUrl('Bonjour JC Services, j’ai une question concernant mes données.'))}" target="_blank" rel="noopener noreferrer">JC Services sur WhatsApp</a>.</p><p class="note">Les coordonnées légales du responsable et les durées de conservation des demandes et échanges WhatsApp restent à préciser avant publication définitive.</p>`);
const guideImage = guide => '<img class="guide-image" src="/editorial/'+esc(guide.image)+'.webp" alt="'+esc(guide.alt)+'" width="520" height="390">';
function guideCard(guide) {
 return `<a class="guide-card" href="${esc(guidePath(guide.slug))}">${guideImage(guide)}<p class="eyebrow">${esc(guide.category)}</p><h2>${esc(guide.title)}</h2></a>`;
}
page('/guides/', 'Guides pratiques', 'Des guides pratiques pour comparer les formules, choisir ses écouteurs et préparer une demande WhatsApp.', `
 <nav aria-label="Fil d’Ariane"><a href="/">JC Store</a> / Guides pratiques</nav>
 <h1>Guides pratiques</h1>
 <div class="guide-list">${guides.map(guideCard).join('')}</div>`);
for (const guide of guides) {
 page(guidePath(guide.slug), guide.title, guide.intro, `
  <nav aria-label="Fil d’Ariane"><a href="/">JC Store</a> / <a href="/guides/">Guides pratiques</a> / ${esc(guide.category)}</nav>
  <article class="guide-article"><div class="guide-heading"><div><p class="eyebrow">${esc(guide.category)}</p><h1>${esc(guide.title)}</h1>
  <p class="guide-intro">${esc(guide.intro)}</p></div>${guideImage(guide)}</div>
  <div class="guide-copy">${guide.sections.map(section => `<section><h2>${esc(section.title)}</h2><p>${esc(section.text)}</p></section>`).join('')}
  <a class="primary" href="${esc(guide.next.href)}">${esc(guide.next.label)} →</a></div></article>
  <nav class="guide-related" aria-label="Autres guides"><strong>À lire aussi</strong>${guides.filter(other => other.slug !== guide.slug).map(other => `<a href="${esc(guidePath(other.slug))}">${esc(other.title)}</a>`).join('')}</nav>`);
}

writeFileSync('dist/sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+[BUSINESS.siteUrl,...links].map(x=>'<url><loc>'+esc(x)+'</loc></url>').join('')+'</urlset>\n');
writeFileSync('dist/catalogue-version.json',JSON.stringify(await createPublicCatalogue())+'\n');
console.log('JC Store : '+links.length+' pages statiques générées.');
