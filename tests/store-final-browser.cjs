const {chromium}=require('playwright');const assert=require('node:assert/strict');const fs=require('node:fs');fs.mkdirSync('test-results/screenshots',{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});try{const base='http://127.0.0.1:4173';for(const width of [320,390,768,1280,1440]){const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));for(const path of ['/offres/google-one/','/?offre=google-one','/?offre=google-one-400&duree=1+mois']){
 await page.goto(base+path);
 const detail=page.locator(path.startsWith('/offres/')?'article':'dialog[aria-labelledby="product-title"]');
 await detail.getByRole('heading',{name:'Google One',exact:true}).waitFor();
 assert.doesNotMatch(await detail.innerText(),/\d\s*(Go|To|GB|TB|mois)|FCFA|panier|paiement/i);
 // One order link, one recipient-free share link, and one navigation link.
 const standalone=path.startsWith('/offres/');
 const links=await detail.locator('a').allTextContents();
 const navigation=standalone?'Retour à la boutique':'Ouvrir la fiche partageable';
 assert.deepEqual(links.map(s=>s.trim()).sort(),['Choisir sur WhatsApp','Partager sur WhatsApp',navigation].sort());
 assert.equal(await detail.getByRole('link',{name:navigation,exact:true}).getAttribute('href'),standalone?'/#catalogue':'/offres/google-one/');
 const share=new URL(await detail.getByRole('link',{name:'Partager sur WhatsApp',exact:true}).getAttribute('href'));
 assert.equal(share.origin+share.pathname,'https://wa.me/');
 assert.match(share.searchParams.get('text'),/Google One/);
 assert.ok(share.searchParams.get('text').endsWith(base+'/offres/google-one/'));
 assert.doesNotMatch(share.searchParams.get('text'),/FCFA|\d\s*(Go|To|GB|TB|mois)/i);
 const url=new URL(await detail.getByRole('link',{name:'Choisir sur WhatsApp'}).getAttribute('href'));
 assert.equal(url.origin+url.pathname,'https://wa.me/22660084067');
 assert.match(url.searchParams.get('text'),/Google One/);
 assert.doesNotMatch(url.searchParams.get('text'),/\d|FCFA/);
}
await page.goto(base);const version=await page.request.get(base+'/catalogue-version.json');assert.equal(version.status(),200);const manifest=await version.json();assert.match(manifest.version,/^[0-9a-f]{64}$/);assert.equal(manifest.payload.products.length,26);assert.equal(manifest.payload.products.reduce((n,p)=>n+p.prices.length,0),63);await page.locator('#catalogue').getByRole('heading',{name:width<=700?'Catalogue':'Explorez le catalogue.',exact:true}).waitFor();
const home=page.locator('#accueil');
const shortcuts=home.getByRole('group',{name:'Budgets'}).getByRole('button');
assert.equal(await shortcuts.count(),width<=700?0:3);
assert.deepEqual(await page.locator('#contenu > section').evaluateAll(nodes=>nodes.map(n=>n.id)),['accueil','catalogue','tarifs','commande','faq','contact']);
assert.equal(await page.locator('#journal, header a[href="#journal"], header a[href="/guides/"]').count(), 0);
assert.equal(await page.locator('#faq h3 button').count(), 5);
assert.equal(await page.locator('#contact form').count(), 0);
const support = page.locator('#contact').getByRole('link', {name:'Écrire sur WhatsApp'});
const contactUrl = new URL(await support.getAttribute('href'));
assert.equal(contactUrl.origin + contactUrl.pathname, 'https://wa.me/22660084067');
assert.match(contactUrl.searchParams.get('text'), /Bonjour JC Services/);
assert.equal(await page.locator('#faq a[href*="wa.me"],#contact a[href*="wa.me"]').count(), 1);
assert.equal(await page.locator('footer').getByRole('link',{name:'Guides pratiques'}).getAttribute('href'), '/guides/');
if (width <= 900) await page.getByRole('button', {name:'Menu principal'}).click();
const navigation = page.locator(width <= 900 ? '#store-mobile-menu' : '.store-nav-links');
assert.deepEqual(await navigation.locator('a').evaluateAll(links => links.slice(0,4).map(a => a.textContent.trim())),
 ['Catalogue','Packs','Comment commander','Aide']);
assert.equal(await navigation.locator('a[href="#journal"],a[href="/guides/"]').count(), 0);
await navigation.getByRole('link',{name:'Comment commander'}).click();
await page.waitForURL(url => url.hash === '#commande');
await page.locator('#commande h2').waitFor();
assert.equal(await page.locator('#store-mobile-menu').count(), 0);
if(width>700){
 const prices=await home.locator('.edition-featured small').allTextContents();
 assert.deepEqual(prices.map(label=>label.replace(/\s/g,'')),['3000FCFA/mois','2000FCFA/mois','4000FCFA/mois','5000FCFA/an']);
 assert.ok(await shortcuts.first().isVisible());
 assert.equal(await home.getByRole('group',{name:'Univers'}).getByRole('button').count(),7);
 await shortcuts.first().click();
 assert.equal(await page.locator('#catalogue').getByLabel('Budget maximum').inputValue(),'2500');
 await home.getByRole('group',{name:'Univers'}).getByRole('button',{name:'Musique'}).click();
 assert.equal(await page.locator('#catalogue').getByLabel('Budget maximum').inputValue(),'');
 await page.goto(base);
}else{
 await home.getByText(/en FCFA, confirmés sur WhatsApp/).waitFor();
 await home.getByText(/Tarifs en FCFA · Sans prélèvement automatique/).waitFor();
}
if(width<701){await page.getByRole('button',{name:'Menu principal'}).click();await page.getByRole('button',{name:'Thème sombre',exact:true}).click()}else await page.getByRole('button',{name:'Activer le mode sombre'}).click();
await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
await page.locator(width<=700?'#catalogue':'#accueil').getByRole('button',{name:'Rechercher une offre',exact:true}).click();assert.equal(await page.evaluate(()=>document.activeElement.id),'catalogue-search');await page.getByLabel('Rechercher dans le catalogue').fill('Netflix');await page.getByRole('button',{name:'Effacer la recherche'}).click();
const managerLink=page.getByRole('link',{name:'Espace équipe · JC Manager',exact:true});assert.equal(await managerLink.count(),1);assert.equal(await managerLink.getAttribute('href'),'/manager/');assert.match(await managerLink.getAttribute('rel'),/nofollow/);
await page.screenshot({path:'test-results/screenshots/final-dark-'+width+'.png',animations:'disabled'});
const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,items:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1&&!e.closest('.no-scrollbar,.store-recent,.store-compare-scroll')}).slice(0,15).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,120),right:Math.round(e.getBoundingClientRect().right)}))}));assert.ok(overflow.scroll<=overflow.width+1,JSON.stringify(overflow));
await page.getByRole('button',{name:'Découvrir Netflix',exact:true}).click();const d=page.locator('dialog[aria-labelledby="product-title"]');await d.waitFor({state:'visible'});await d.getByRole('button',{name:'Ajouter au panier'}).click();const cart=page.locator('dialog[aria-labelledby="cart-title"]');await cart.waitFor({state:'visible'});assert.equal(await cart.locator('input[type=tel],input[type=radio],input[type=file]').count(),0);
assert.doesNotMatch(await cart.innerText(),/paiement|Mobile Money|transfert|justificatif/i);
await cart.getByRole('button',{name:'Vérifier ma demande'}).click();
const quote=await cart.locator('textarea').inputValue();
assert.match(quote,/Netflix/);
assert.doesNotMatch(quote,/Moyen de règlement|paiement|transfert/);
const wa=cart.getByRole('link',{name:'Ouvrir WhatsApp'});const u=new URL(await wa.getAttribute('href'));assert.equal(u.hostname,'wa.me');assert.equal(u.pathname,'/22660084067');await cart.getByRole('button',{name:'Fermer le panier'}).click();await cart.waitFor({state:'hidden'});await page.waitForFunction(()=>document.body.style.overflow!=='hidden');
assert.equal(u.searchParams.get('text'),quote);
await page.goto(base+'/guides/');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');assert.equal(await page.getByRole('link',{name:'Espace équipe · JC Manager',exact:true}).getAttribute('href'),'/manager/');
await page.goto(base+'/offres/');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');const links=await page.locator('.listing a').evaluateAll(a=>a.map(x=>x.getAttribute('href')));assert.equal(links.length,26);for(const path of links){const r=await page.request.get(base+path);assert.equal(r.status(),200,path);const html=await r.text();assert.match(html,path==='/offres/google-one/'?/Choisir sur WhatsApp/:/Formules et montants indicatifs/,path);assert.ok(html.includes('href="/manager/"'),path)}
await page.getByRole('link',{name:'Espace équipe · JC Manager',exact:true}).click();await page.getByRole('heading',{name:'Espace non configuré'}).waitFor();assert.equal(new URL(page.url()).pathname,'/manager/');assert.equal(await page.locator('meta[name="robots"][content="noindex,nofollow"]').count(),1);assert.deepEqual(errors,[]);await page.close()}console.log('Recette finale: 320/390/768/1280/1440px, sombre, dialogue, confidentialité, 26 fiches : OK')}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
