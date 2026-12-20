const {navigateModule}=require('./manager-navigation.cjs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
module.exports=async function checkFinanceBrowser({email,password,localOrigin,reference,itemId,orderId}){
 assert.equal(localOrigin,'http://127.0.0.1:54321');
 const uiOrigin='http://127.0.0.1:4173',projectOrigin='https://iuhepuyfkplgznrqmxyn.supabase.co';
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===uiOrigin||url.protocol==='data:')return route.continue();
   if(url.origin!==projectOrigin)return route.abort();
   return route.fulfill({response:await route.fetch({url:localOrigin+url.pathname+url.search,maxRedirects:0})});
  });
  await page.goto(uiOrigin+'/manager/');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button',{name:'Se connecter',exact:true}).click();
  await page.getByRole('heading',{name:"Échéances",exact:true}).waitFor();
  await navigateModule(page,'Promotions');
  await page.getByRole('region',{name:'Gestion des promotions'}).waitFor();
  await navigateModule(page,"Échéances");
  const reminder=page.getByRole('region',{name:'Rappels du registre'});await reminder.getByRole('button',{name:/Échéances atteintes/}).click();await page.getByLabel('Statut du registre').waitFor();assert.equal(await page.getByLabel('Statut du registre').inputValue(),'expired');await navigateModule(page,"Échéances");await reminder.getByRole('button',{name:/Échéances sous 7 jours/}).click();assert.equal(await page.getByLabel('Statut du registre').inputValue(),'due');await navigateModule(page,"Échéances");
  await navigateModule(page,'Abonnements');
  const sub=page.locator('.jc-subscription-card').filter({hasText:'2027-03-07'}).first();
  await sub.waitFor();assert.match(await sub.textContent(),/2026-12-07/);assert.match(await sub.textContent(),/Téléphone : \+226/);
  await page.getByLabel('Rechercher par',{exact:true}).selectOption('product');await page.getByLabel('Rechercher un abonnement').fill('Netflix');await page.getByRole('button',{name:'Rechercher',exact:true}).click();await sub.waitFor();
  const register=page.locator('.jc-register');await register.getByText('Chargement du registre…').waitFor({state:'hidden'});
  await register.getByRole('button',{name:'Nouvel abonnement',exact:true}).click();
  await register.getByLabel('Nom',{exact:true}).fill('Client registre CI');await register.getByLabel('Prénom',{exact:true}).fill('Mobile');
  await register.getByLabel('Téléphone (facultatif)',{exact:true}).fill('+22670000021');await register.getByLabel('Adresse e-mail confiée au client (facultative)',{exact:true}).fill('registre@example.invalid');
  await register.getByLabel('Abonnement concerné',{exact:true}).fill('Service registre CI');await register.getByLabel('Date d’abonnement',{exact:true}).fill('2026-01-31');await register.getByLabel('Durée en mois',{exact:true}).fill('3');
  await register.getByText('2026-04-30',{exact:true}).waitFor();await register.getByRole('button',{name:'Enregistrer l’abonnement',exact:true}).click();
  const registered=register.locator('article').filter({hasText:'Service registre CI'});await registered.waitFor();assert.match(await registered.textContent(),/registre@example.invalid/);
  await page.reload();await registered.waitFor();await page.setViewportSize({width:1440,height:900});await registered.waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.setViewportSize({width:390,height:844});
  const manifest=await page.request.get(uiOrigin+'/manager/manifest.webmanifest');assert.equal(manifest.status(),200);assert.equal((await manifest.json()).start_url,'/manager/');
  await registered.getByRole('button',{name:'Archiver',exact:true}).click();await register.getByRole('dialog',{name:'Archiver cet abonnement',exact:true}).getByRole('button',{name:'Archiver',exact:true}).click();await register.getByText('Abonnement archivé.',{exact:true}).waitFor();await register.getByLabel('Statut du registre').selectOption('archived');await registered.waitFor();
  await register.getByLabel('Statut du registre').selectOption('all');
  await register.locator('summary').click();
  const old={version:1,clients:[{id:'00000000-0000-4000-8000-000000000921',name:'Transfert CI',phone:'',note:''}],sales:[{id:'00000000-0000-4000-8000-000000000922',clientId:'00000000-0000-4000-8000-000000000921',offer:'Ancien abonnement CI',amount:3000,paid:3000,due:'2027-03-31',startsOn:'2027-01-31',months:2}]};
  await register.getByLabel('Choisir une sauvegarde JSON').setInputFiles({name:'local.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(old))});
  await register.getByLabel('Abonnement à reprendre').selectOption(old.sales[0].id);await register.getByRole('button',{name:'Vérifier la fiche avant transfert'}).click();
  assert.ok(await register.getByRole('button',{name:'Enregistrer l’abonnement',exact:true}).isDisabled());await register.getByRole('checkbox',{name:'J’ai vérifié les dates et je confirme le transfert de cette fiche.'}).check();
  await register.getByRole('button',{name:'Enregistrer l’abonnement',exact:true}).click();await register.locator('article').filter({hasText:'Ancien abonnement CI'}).waitFor();
  assert.equal(await sub.getByRole('button',{name:/commande|règlement/i}).count(),0);
  await sub.getByRole('button',{name:'Fiche client'}).click();
  await page.getByRole('link',{name:'Contacter sur WhatsApp'}).waitFor();
  assert.equal(await page.getByText(/Règlements vérifiés|Solde confirmé|Encaissé/).count(),0);
  await page.getByRole('button',{name:'Fermer la fiche'}).click();
  await page.setViewportSize({width:1440,height:900});
  await navigateModule(page,"Échéances");

  await page.reload();await page.getByRole('heading',{name:"Échéances",exact:true}).waitFor();assert.equal(await page.getByLabel('Adresse e-mail').count(),0);
  await page.goto(uiOrigin+'/');await page.goto(uiOrigin+'/manager/');await page.getByRole('heading',{name:"Échéances",exact:true}).waitFor();assert.equal(await page.getByLabel('Mot de passe',{exact:true}).count(),0);
  for(const hash of ['paiements','direct-payments','finance','commandes','automation']){
    await page.evaluate(h=>location.hash=h,hash);
    await page.getByRole('heading',{name:'Échéances',level:1}).waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(),/finance|paiement|règlement|justificatif|solde/i);
  }
  await navigateModule(page,'Paramètres');
  await page.getByRole('heading',{name:'Compte et sécurité'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Finance'}).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.getByRole('button',{name:'Se déconnecter',exact:true}).click();
  await page.getByRole('button',{name:'Se connecter',exact:true}).waitFor();
  assert.equal(await page.getByText(reference,{exact:false}).count(),0);
  await page.reload();await page.getByRole('button',{name:'Se connecter',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:"Échéances",exact:true}).count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
};
