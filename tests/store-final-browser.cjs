const {chromium}=require('playwright');const assert=require('node:assert/strict');const fs=require('node:fs');fs.mkdirSync('test-results/screenshots',{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});try{const base='http://127.0.0.1:4173';for(const width of [320,390,1440]){const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base);const version=await page.request.get(base+'/catalogue-version.json');assert.equal(version.status(),200);const manifest=await version.json();assert.match(manifest.version,/^[0-9a-f]{64}$/);assert.equal(manifest.payload.products.length,26);assert.equal(manifest.payload.products.reduce((n,p)=>n+p.prices.length,0),66);await page.locator('#catalogue').getByRole('heading',{name:'Explorez le catalogue.'}).waitFor();
if(width<701){await page.getByRole('button',{name:'Menu principal'}).click();await page.getByRole('button',{name:'Thème sombre',exact:true}).click()}else await page.getByRole('button',{name:'Activer le mode sombre'}).click();
await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
const managerLink=page.getByRole('link',{name:'Espace équipe · JC Manager',exact:true});assert.equal(await managerLink.count(),1);assert.equal(await managerLink.getAttribute('href'),'/manager/');assert.match(await managerLink.getAttribute('rel'),/nofollow/);
await page.screenshot({path:'test-results/screenshots/final-dark-'+width+'.png',animations:'disabled'});
const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,items:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1&&!e.closest('.no-scrollbar,.store-recent,.store-compare-scroll')}).slice(0,15).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,120),right:Math.round(e.getBoundingClientRect().right)}))}));assert.ok(overflow.scroll<=overflow.width+1,JSON.stringify(overflow));
await page.getByRole('button',{name:'Découvrir Netflix',exact:true}).click();const d=page.locator('dialog[aria-labelledby="product-title"]');await d.waitFor({state:'visible'});const productRequest=new URL(await d.getByRole('link',{name:'WhatsApp',exact:true}).getAttribute('href')).searchParams.get('text');
await d.getByRole('button',{name:'Ajouter au panier'}).click();const cart=page.locator('dialog[aria-labelledby="cart-title"]');await cart.waitFor({state:'visible'});const undecided=cart.getByRole('radio',{name:'À convenir sur WhatsApp',exact:true});
assert.equal(await undecided.isChecked(),true);
await cart.getByRole('button',{name:'Vérifier ma demande'}).click();
assert.equal(await cart.locator('textarea').inputValue(),productRequest);
await cart.getByRole('button',{name:'Modifier ma sélection'}).click();
await cart.getByRole('radio',{name:'Orange Money',exact:true}).check();
await cart.getByRole('button',{name:'Vérifier ma demande'}).click();
assert.match(await cart.locator('textarea').inputValue(),/Moyen de règlement préféré : Orange Money/);
await cart.getByRole('button',{name:'Modifier ma sélection'}).click();
for (const method of ['Carte bancaire (Visa / Mastercard)', 'Espèces', 'Virement bancaire', 'Autre moyen de règlement']) {
 await cart.getByRole('radio',{name:method,exact:true}).check();
 await cart.getByRole('button',{name:'Vérifier ma demande'}).click();
 const message = await cart.locator('textarea').inputValue();
 assert.ok(message.includes('Moyen de règlement préféré : '+method));
 const href = await cart.getByRole('link',{name:'Ouvrir WhatsApp'}).getAttribute('href');
 assert.equal(new URL(href).searchParams.get('text'),message);
 await cart.getByRole('button',{name:'Modifier ma sélection'}).click();
}
await undecided.check();
await cart.getByLabel('Nom',{exact:true}).fill('TEST CI');await cart.getByRole('button',{name:'Vérifier ma demande'}).click();assert.match(await cart.locator('textarea').inputValue(),/TEST CI/);const wa=cart.getByRole('link',{name:'Ouvrir WhatsApp'});const u=new URL(await wa.getAttribute('href'));assert.equal(u.hostname,'wa.me');assert.equal(u.pathname,'/22660084067');await cart.getByRole('button',{name:'Fermer le panier'}).click();await cart.waitFor({state:'hidden'});await page.waitForFunction(()=>document.body.style.overflow!=='hidden');
assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('TEST CI')),false);
await page.goto(base+'/guides/');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');assert.equal(await page.getByRole('link',{name:'Espace équipe · JC Manager',exact:true}).getAttribute('href'),'/manager/');
await page.goto(base+'/offres/');assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');const links=await page.locator('.listing a').evaluateAll(a=>a.map(x=>x.getAttribute('href')));assert.equal(links.length,26);for(const path of links){const r=await page.request.get(base+path);assert.equal(r.status(),200,path);const html=await r.text();assert.match(html,/Formules et montants indicatifs/,path);assert.ok(html.includes('href="/manager/"'),path)}
await page.getByRole('link',{name:'Espace équipe · JC Manager',exact:true}).click();await page.getByRole('heading',{name:'Espace non configuré'}).waitFor();assert.equal(new URL(page.url()).pathname,'/manager/');assert.equal(await page.locator('meta[name="robots"][content="noindex,nofollow"]').count(),1);assert.deepEqual(errors,[]);await page.close()}console.log('Recette finale: 320/390/1440px, sombre, dialogue, confidentialité, 26 fiches : OK')}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
