const {chromium}=require('playwright');const assert=require('node:assert/strict');
(async()=>{const b=await chromium.launch({headless:true});try{const c=await b.newContext({viewport:{width:390,height:844}});const page=await c.newPage();const external=[];page.on('request',q=>{if(!q.url().startsWith('http://127.0.0.1:4173/'))external.push(q.url())});
await page.goto('http://127.0.0.1:4173/manager/local/');await page.getByRole('heading',{name:'JC Manager',exact:true}).waitFor();assert.equal(await page.getByLabel('Adresse e-mail').count(),0);
await page.getByLabel('Nom',{exact:true}).fill('Client PWA CI');await page.getByLabel('Téléphone',{exact:true}).fill('+22670000000');await page.getByRole('button',{name:'Enregistrer le client'}).click();
await page.getByRole('button',{name:'Ajouter une vente'}).click();await page.getByLabel('Offre',{exact:true}).fill('Netflix');await page.getByLabel('Montant FCFA',{exact:true}).fill('3000');await page.getByLabel('Montant reçu FCFA',{exact:true}).fill('1000');await page.getByLabel('Échéance facultative').fill('2026-12-31');await page.getByRole('button',{name:'Enregistrer la vente'}).click();await page.getByRole('button',{name:'Abonnements',exact:true}).click();await page.getByText('Client PWA CI · Netflix',{exact:true}).waitFor();
await page.getByRole('button',{name:/Soldes à recevoir/}).click();
assert.equal(await page.getByLabel('Afficher les ventes').inputValue(),'outstanding');
await page.getByText('Client PWA CI · Netflix',{exact:true}).waitFor();
await page.getByRole('button',{name:/Échéances arrivées/}).click();
assert.equal(await page.getByLabel('Filtrer les abonnements',{exact:true}).inputValue(),'arrived');
for (const width of [320,390,768,1440]) {
 await page.setViewportSize({width,height:844});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
}
await page.setViewportSize({width:390,height:844});
await page.getByText(/Application prête hors ligne/).waitFor();await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
await c.setOffline(true);await page.reload();await page.getByText('Client PWA CI',{exact:true}).waitFor();await page.getByRole('button',{name:'Abonnements',exact:true}).click();await page.getByText('Client PWA CI · Netflix',{exact:true}).waitFor();const wa=page.getByRole('link',{name:'Préparer un rappel WhatsApp'});assert.equal(new URL(await wa.getAttribute('href')).pathname,'/22670000000');const [reminder]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Exporter un rappel calendrier'}).click()]);assert.match(reminder.suggestedFilename(),/^jc-echeance-.*\.ics$/);await page.getByRole('button',{name:'Préparer le renouvellement'}).click();assert.equal(await page.getByLabel('Montant reçu FCFA').inputValue(),'0');assert.equal(await page.getByLabel('Offre',{exact:true}).inputValue(),'Netflix');await page.getByRole('button',{name:'Enregistrer la vente'}).click();await page.getByRole('button',{name:'Abonnements',exact:true}).click();assert.equal(await page.getByText('Client PWA CI · Netflix',{exact:true}).count(),1);assert.ok(!external.some(u=>u.includes('supabase.co')));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
await page.getByRole('button',{name:'Sauvegarde',exact:true}).click();const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Exporter la sauvegarde JSON'}).click()]);assert.match(file.suggestedFilename(),/^jc-manager-local-/);console.log('PWA locale : gestion, renouvellement, hors ligne et sauvegarde vérifiés.');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
