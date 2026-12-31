import {navigateModule} from './manager-navigation.cjs';
// P0-C + V3.3 Promotions end-to-end acceptance, on the disposable local Supabase stack only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');

// The initial line price is visible before the catalogue check finishes.
// Wait for the WhatsApp link that reflects the verified price.
async function checkQuotedTotal(store, expected) {
  const basket = store.locator('dialog[aria-labelledby="cart-title"]');
  assert.equal(await basket.getByRole('radio').count(),0);
  const link = basket.getByRole('link', { name: 'Continuer sur WhatsApp', exact: true });
  await link.waitFor();
  const url = new URL(await link.getAttribute('href'));
  assert.equal(url.hostname, 'wa.me');
  const total = url.searchParams.get('text')?.match(/TOTAL INDICATIF : ([\s\d]+)FCFA/);
  assert.ok(total, 'Le récapitulatif doit contenir le montant vérifié');
  assert.equal(Number(total[1].replace(/\s/g, '')), expected);
}

async function confirmDialog(page, buttonLabel) {
  const dlg = page.locator('dialog.jc-confirm-dialog[open]');
  await dlg.waitFor();
  await dlg.getByRole('button', { name: buttonLabel, exact: true }).click();
  await dlg.waitFor({ state: 'hidden' });
}

const settings=JSON.parse(execFileSync('supabase',['status','--output','json'],{encoding:'utf8'}));
assert.equal(settings.API_URL,'http://127.0.0.1:54321');
const db=new URL(settings.DB_URL);
assert.equal(db.hostname,'127.0.0.1');assert.equal(db.port,'54322');
const sql=q=>execFileSync('psql',[settings.DB_URL,'-v','ON_ERROR_STOP=1','-c',q],{stdio:'pipe'});
sql("notify pgrst, 'reload schema'");
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(settings.API_URL,settings.SERVICE_ROLE_KEY,opts);
const email='p0c-'+randomUUID()+'@example.invalid',password=randomUUID();
const created=await admin.auth.admin.createUser({email,password,email_confirm:true});
assert.ifError(created.error);const id=created.data.user.id;assert.match(id,/^[0-9a-f-]{36}$/);
sql(`insert into jc_private.staff(user_id,role) values('${id}','owner');update jc_private.manager_access set mode='owner_only',owner_id='${id}'`);
const owner=createClient(settings.API_URL,settings.ANON_KEY,opts);
assert.ifError((await owner.auth.signInWithPassword({email,password})).error);
let ready=false;
for(let i=0;i<20;i++){const r=await owner.rpc('jc_list_subscriptions_v2',{p_query:'',p_status:'all',p_offset:0});if(!r.error){ready=true;break}if(r.error.code!=='PGRST202')throw Error(r.error.message);await new Promise(r=>setTimeout(r,500))}
assert.ok(ready,'Read API unavailable');
const before=await owner.rpc('jc_dashboard');assert.ifError(before.error);
const uiOrigin='http://127.0.0.1:4175',projectOrigin='https://iuhepuyfkplgznrqmxyn.supabase.co';
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const editorReads=[];page.on('request',r=>{if(/\/rest\/v1\/(rpc\/jc_find_customers_v2|jc_products|jc_prices)(\?|$)/.test(r.url()))editorReads.push(r.url().split('?')[0])});
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===uiOrigin||u.protocol==='data:')return route.continue();if(u.origin!==projectOrigin)return route.abort();return route.fulfill({response:await route.fetch({url:settings.API_URL+u.pathname+u.search,maxRedirects:0})})});
 await page.goto(uiOrigin+'/manager/');
 await page.getByLabel('Adresse e-mail').fill(email);
 await page.getByLabel('Mot de passe').fill(password);
 await page.getByRole('button',{name:'Se connecter',exact:true}).click();
 await page.getByRole('heading',{name:'Abonnements',exact:true,level:1}).waitFor();
 await navigateModule(page,'Abonnements');
 const panel=page.getByRole('region',{name:'Registre canonique V2'});
 await panel.getByRole('heading',{name:'Registre des abonnements'}).waitFor();
 await panel.getByText('Chargement du registre…').waitFor({state:'hidden'});
 const openEditor=panel.getByRole('button',{name:'Nouvel abonnement',exact:true}).and(panel.locator('[aria-controls="jc-v2-editor"]'));
 assert.equal(await page.getByRole('navigation',{name:'Sections des abonnements'}).count(),0);
 assert.equal(await page.getByRole('region',{name:'Rapprochement des anciens abonnements'}).count(),0);
 assert.equal(await panel.getByRole('checkbox',{name:'Nouveau client'}).isVisible(),false);
 const baselineReads=editorReads.length;
 await page.waitForTimeout(350);
 assert.equal(editorReads.length,baselineReads,'Closed editor must not load contacts or catalogue');
 await openEditor.click();
 await panel.getByRole('heading',{name:'Nouvel abonnement',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Nouvel abonnement');
 await page.keyboard.press('Escape');
 await openEditor.waitFor();
 await page.waitForFunction(()=>document.activeElement?.textContent==='Nouvel abonnement');
 assert.equal(await panel.getByRole('heading',{name:'Nouvel abonnement',exact:true}).isVisible(),false);
 await openEditor.click();
 const name='Client P0C '+randomUUID().slice(0,8);
 await panel.getByRole('checkbox',{name:'Nouveau client'}).check();
 await panel.getByLabel('Nom du client',{exact:true}).fill(name);
 await panel.getByLabel('Service ou formule',{exact:true}).fill('Service P0C CI');
 const account=panel.locator('#jc-v2-form').getByLabel('Compte confié (facultatif)',{exact:true});
 const memo=panel.locator('#jc-v2-form').getByLabel('Notes internes (facultatif)',{exact:true});
 for(const width of [320,390,768,1440]) {
  await page.setViewportSize({width,height:900});
  assert.ok(await account.isVisible(),'Compte confié visible à '+width);
 }
 await page.setViewportSize({width:390,height:844});
 assert.equal(await account.evaluate(el=>el.required),false);
 await account.fill('compte-ci@example.invalid');
 await memo.fill('Profil 2');
 const start=new Date().toISOString().slice(0,10);
 await panel.getByLabel('Date de début',{exact:true}).fill(start);
 await panel.getByLabel('Durée (mois)',{exact:true}).fill('2');
 await panel.getByRole('button',{name:'Enregistrer l’abonnement',exact:true}).click();
 const card=panel.locator('article.jc-subscription-card').filter({hasText:name});
 await card.waitFor();assert.match(await card.textContent(),/Activation en attente/);
 await panel.getByLabel('Rechercher un abonnement').fill(name);
 await panel.getByLabel('Statut de l’abonnement').selectOption('pending_activation');
 await card.waitFor();
 await card.getByRole('button',{name:'Activer',exact:true}).click();
 await confirmDialog(page,'Confirmer l’activation');
 await panel.getByText('Aucun abonnement dans cette sélection.').waitFor();
 await panel.getByLabel('Statut de l’abonnement').selectOption('active');
 await card.waitFor();assert.match(await card.textContent(),/Actif/);
 const file=panel.getByRole('region',{name:'Fiche abonnement V2'});
 const openCardAction=async (row,action)=>{
  await row.getByRole('button',{name:/^Autres actions pour /}).click();
  const menu=page.getByRole('dialog',{name:'Actions pour '+name,exact:true});
  await menu.getByRole('button',{name:action,exact:true}).click();
 };
 await card.locator('button.jc-card-title-btn').click();
 await file.getByText('compte-ci@example.invalid',{exact:true}).waitFor();
 await file.getByText('Profil 2',{exact:true}).waitFor();
 await file.getByRole('button',{name:'Modifier le compte et les notes'}).click();
 await file.getByLabel('Compte confié (facultatif)').fill('corrige@example.invalid');
 await file.getByLabel('Notes internes (facultatif)').fill('Profil 3');
 await file.getByRole('button',{name:'Enregistrer les modifications'}).click();
 await file.getByText('corrige@example.invalid',{exact:true}).waitFor();
 await file.getByRole('button',{name:'Modifier les dates et la durée'}).click();
 const correctedStart=new Date(Date.now()-86400000).toISOString().slice(0,10);
 await file.getByLabel('Début de la période').fill(correctedStart);
 await file.getByLabel('Durée de la période').selectOption('3');
 const correctedEnd=await file.getByLabel('Fin de validité (non incluse)').inputValue();
 assert.ok(correctedEnd>start);
 await file.getByRole('button',{name:'Enregistrer les dates'}).click();
 await file.getByText(correctedStart+' — '+correctedEnd,{exact:true}).waitFor();
 await file.getByRole('button',{name:'Suspendre le suivi',exact:true}).click();
 await confirmDialog(page,'Confirmer la suspension');
 await file.getByRole('button',{name:'Reprendre le suivi',exact:true}).click();
 await confirmDialog(page,'Confirmer la reprise');
 await file.getByRole('button',{name:'Suspendre le suivi',exact:true}).waitFor();
 await file.getByRole('button',{name:'Fermer la fiche'}).click();
 await card.waitFor();
 // V6: verify server persistence on remount and explicit confirmation.
 const switchView=label=>panel.getByRole('button',{name:label,exact:true}).click();
 await switchView('Relances');
 await switchView('Actifs (promo)');
 const followup=panel.locator('.jc-followup-row').filter({hasText:name});
 await followup.waitFor();
 await followup.getByRole('button',{name:'Copier',exact:true}).click();
 await followup.locator('.jc-followup-check[aria-pressed="false"]').click();
 await followup.locator('.jc-followup-check[aria-pressed="true"]').waitFor();
 await switchView('Comptes partagés');
 const accountRow=panel.locator('.jc-shared-account-block').filter({hasText:'corrige@example.invalid'});
 await accountRow.getByRole('button',{name:'Réduire la capacité maximale'}).click();
 await accountRow.getByText('Max 4',{exact:true}).waitFor();
 // The supplier covers the corrected client period exactly. No warning until it is extended.
 await accountRow.getByRole('button',{name:'Ajouter une date'}).click();
 await accountRow.getByLabel('Fin de validité du compte (non incluse)',{exact:true}).fill(correctedEnd);
 await accountRow.getByRole('button',{name:'Enregistrer la date'}).click();
 await accountRow.getByText('Date fournisseur enregistrée.',{exact:true}).waitFor();
 assert.equal(await accountRow.locator('.jc-provider-overrun').count(),0);
 await switchView('Relances');
 await switchView('Actifs (promo)');
 await followup.locator('.jc-followup-check[aria-pressed="true"]').waitFor();
 await followup.locator('.jc-followup-check').click();
 await followup.locator('.jc-followup-check[aria-pressed="false"]').waitFor();
 await switchView('Comptes partagés');
 await accountRow.getByText('Max 4',{exact:true}).waitFor();
 await accountRow.getByRole('button',{name:'Modifier la date'}).waitFor();
 await switchView('Liste');
 await openCardAction(card,'Renouveler (dates personnalisées)');
 await panel.locator('#jc-v2-form .jc-provider-warning').getByText(/avant la fin de l’abonnement/).waitFor();
 await panel.getByRole('button',{name:'Créer la nouvelle période',exact:true}).click();
 await panel.getByRole('button',{name:'Créer la nouvelle période',exact:true}).waitFor({state:'hidden'});
 await card.waitFor();
 await switchView('Comptes partagés');
 // Le récapitulatif fournisseur reste visible même quand les clients sont masqués.
 await accountRow.getByText(/Un abonnement dépasse cette date/).waitFor();
 assert.equal(await accountRow.locator('.jc-shared-members-table').count(),0);
 await accountRow.getByRole('button',{name:'Afficher les clients de corrige@example.invalid',exact:true}).click();
 await accountRow.getByText('Dépasse la validité',{exact:true}).waitFor();
 await accountRow.getByRole('button',{name:'Masquer les clients de corrige@example.invalid',exact:true}).click();
 await accountRow.getByText(/Un abonnement dépasse cette date/).waitFor();
 await accountRow.getByRole('button',{name:'Afficher les clients de corrige@example.invalid',exact:true}).click();
 await accountRow.getByText('Dépasse la validité',{exact:true}).waitFor();
 await accountRow.getByText('1 occupée',{exact:true}).waitFor();
 await accountRow.getByText('0 réservées',{exact:true}).waitFor();
 const exactButton=(scope,name)=>scope.getByRole('button',{name,exact:true});
 await exactButton(accountRow,'Renouveler le compte').click();
 const renewalStart=accountRow.getByLabel('Début du renouvellement',{exact:true});
 const renewalEnd=accountRow.getByLabel('Fin du renouvellement (non incluse)',{exact:true});
 assert.equal(await renewalStart.inputValue(),correctedEnd);
 await accountRow.getByRole('combobox',{name:'Durée du renouvellement',exact:true}).selectOption('3');
 const quickEnd=await renewalEnd.inputValue();
 assert.ok(quickEnd>correctedEnd);
 await renewalEnd.fill(correctedEnd);
 assert.ok(await exactButton(accountRow,'Enregistrer le renouvellement').isDisabled());
 await renewalEnd.fill(quickEnd);
 await exactButton(accountRow,'Enregistrer le renouvellement').click();
 await accountRow.getByText(/Dernier renouvellement du/).waitFor();
 assert.equal(await accountRow.locator('.jc-provider-overrun').count(),0);
 await switchView('Liste');
 await switchView('Comptes partagés');
 await accountRow.getByText(/Dernier renouvellement du/).waitFor();
 await accountRow.getByRole('button',{name:'Modifier la date'}).click();
 await accountRow.getByRole('button',{name:'Retirer la date'}).click();
 await accountRow.getByText('Date fournisseur retirée.',{exact:true}).waitFor();
 assert.equal(await accountRow.locator('.jc-provider-overrun').count(),0);
 await switchView('Liste');
 await card.waitFor();
 await card.locator('button.jc-card-title-btn').click();
 const detail=panel.getByRole('region',{name:'Fiche abonnement V2'});
 await detail.getByRole('heading',{name:'Historique des périodes (2)',exact:true}).waitFor();
 const phone=detail.locator('dl > div').filter({has:page.getByText('Téléphone',{exact:true})});
 await phone.getByText('Non renseigné',{exact:true}).waitFor();
 await detail.getByText('Renouvellement',{exact:true}).waitFor();
 await detail.getByText('corrige@example.invalid',{exact:true}).waitFor();
 await detail.getByText('Profil 3',{exact:true}).waitFor();
 const historyPeriod=detail.locator('article').filter({hasText:correctedStart+' — '+correctedEnd});
 await exactButton(historyPeriod,'Annuler la période').click();
 await confirmDialog(page,'Confirmer l’annulation');
 await exactButton(historyPeriod,'Rétablir la période').waitFor();
 await exactButton(historyPeriod,'Rétablir la période').click();
 await confirmDialog(page,'Confirmer la restauration');
 await historyPeriod.getByText('Activée',{exact:true}).waitFor();
 await exactButton(historyPeriod,'Supprimer la période').click();
 await confirmDialog(page,'Mettre à la corbeille');
 await exactButton(detail,'Restaurer la période').click();
 await confirmDialog(page,'Confirmer la restauration');
 await historyPeriod.getByText('Activée',{exact:true}).waitFor();
 assert.doesNotMatch(await card.innerText(),/example.invalid|Profil 3/);
 for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});const overflow=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,offenders:[...document.querySelectorAll('.manager-content *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>innerWidth+1}).slice(0,12).map(e=>({tag:e.tagName,cls:typeof e.className==='string'?e.className:'',right:Math.round(e.getBoundingClientRect().right)}))}));assert.ok(overflow.scroll<=width+1,'Horizontal overflow '+JSON.stringify(overflow))}
 await page.reload();
 await panel.getByLabel('Rechercher un abonnement').fill(name);await card.waitFor();
 await card.locator('button.jc-card-title-btn').click();
 await detail.getByRole('heading',{name:'Historique des périodes (2)',exact:true}).waitFor();

 await detail.getByRole('button',{name:'Fermer la fiche'}).click();
 await page.waitForFunction(()=>document.activeElement?.matches('button.jc-card-title-btn'));
 assert.ok(await card.locator('button.jc-card-title-btn').evaluate(el=>el===document.activeElement));
 await panel.getByRole('button',{name:'Effacer la recherche'}).click();
 assert.equal(await panel.getByLabel('Rechercher un abonnement').inputValue(),'');
 assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('placeholder')),'Client, service, téléphone');
 const lookup=await owner.rpc('jc_find_customers_v2',{p_query:name});
 assert.ifError(lookup.error);
 assert.equal(lookup.data.filter(c=>c.name===name&&c.phone==='').length,1,'New customer must be searchable through real PostgREST after reload');
 await openEditor.click();
 const lookupResponse=page.waitForResponse(async res=>res.url().includes('/rest/v1/rpc/jc_find_customers_v2')&&res.request().postDataJSON()?.p_query===name);
 await panel.getByLabel('Rechercher un client',{exact:true}).fill(name);
 const response=await lookupResponse;assert.ok(response.ok(),'UI customer search RPC failed');
 const rows=await response.json(),match=rows.find(c=>c.name===name&&c.phone==='');
 assert.ok(match,'Search response must contain the exact new customer');
 assert.equal(match.id,lookup.data.find(c=>c.name===name).id);
 const select=panel.getByRole('combobox',{name:'Client',exact:true});
 await select.waitFor();
 const clientOption=select.locator('option[value="'+match.id+'"]');
 await clientOption.waitFor({state:'attached'});
 assert.match(await clientOption.textContent(),/Sans téléphone/);
 await select.selectOption(match.id);
 assert.equal(await select.inputValue(),match.id);
 const offers=panel.getByLabel('Offre du catalogue (facultatif)',{exact:true});
 await offers.locator('option[value="netflix"]').waitFor({state:'attached'});
 await offers.selectOption('netflix');
 await panel.getByLabel('Formule',{exact:true}).selectOption('1 mois');
 assert.ok(await account.isVisible(),'Compte confié visible avec une offre du catalogue');
 assert.equal(await account.inputValue(),'');
 assert.equal(await memo.inputValue(),'');
 await panel.getByRole('button',{name:'Enregistrer l’abonnement',exact:true}).click();
 const catalogCard=panel.locator('article.jc-subscription-card').filter({hasText:name}).filter({hasText:'Netflix'});
 await catalogCard.waitFor();
 assert.doesNotMatch(await catalogCard.textContent(),/FCFA|Règlement|Tarif de référence/i);
 // Annual offer in the disposable catalogue. Keep a separate customer for archive tests.
 const annualClient=randomUUID(),annualPeriod=randomUUID();
 assert.ifError((await owner.rpc('jc_create_customer_v2',{p_id:annualClient,p_name:'Test annuel '+annualClient.slice(0,8),p_phone:null})).error);
 assert.ifError((await owner.rpc('jc_create_subscription_v2',{
  p_id:randomUUID(),p_period:annualPeriod,p_customer:annualClient,p_label:null,
  p_start:start,p_end:new Date(Date.parse(start)+365*86400000).toISOString().slice(0,10),
  p_product:'snapchat-annual',p_duration:'1 an (365 jours)',p_expected_price:7000,p_email:null,p_note:null
 })).error);
 assert.ifError((await owner.rpc('jc_activate_period_v2',{p_period:annualPeriod})).error);
 await navigateModule(page,'Statistiques');
 const stats=page.getByRole('region',{name:'Statistiques mensuelles des ventes, services et clients'});
 await stats.getByText(/^Clients · /).waitFor();
 await stats.getByText(/dont 7\s?000 FCFA en offres annuelles/).waitFor();
 await stats.getByRole('tab',{name:/^Services/}).click();
 const annualRow=stats.locator('tbody tr').filter({has:page.getByRole('button',{name:/^Snapchat\+.*annuel/i})});
 await annualRow.waitFor();
 const annualFigures=(await annualRow.locator('td').allTextContents()).map(value=>value.replace(/\s/g,''));
 assert.deepEqual([annualFigures[1],annualFigures[3],annualFigures[4]],['1','7000FCFA','0FCFA']);
 await annualRow.getByRole('button',{name:'Fixer coût',exact:true}).click();
 const annualEditor=stats.locator('.jc-service-cost-row').filter({hasText:/Snapchat\+.*annuel/i});
 assert.equal(await annualEditor.getByRole('combobox').inputValue(),'per_subscriber');
 await annualEditor.getByRole('spinbutton').fill('5000');
 await annualEditor.getByRole('button',{name:'Fixer',exact:true}).click();
 await annualRow.getByText('Achat unique',{exact:true}).waitFor();
 const recurring=(await annualRow.locator('td').allTextContents()).map(value=>value.replace(/\s/g,''));
 assert.deepEqual(recurring.slice(4,7),['0FCFA','0FCFAAchatunique','0FCFA']);
 await annualRow.getByRole('button',{name:/^Snapchat\+.*annuel/i}).click();
 await stats.getByRole('tab',{name:'Synthèse'}).click();
 const amounts=await stats.locator('.jc-finance-strip > div > strong').allTextContents();
 assert.deepEqual(amounts.slice(0,3).map(v=>v.replace(/\s/g,'')),['7000FCFA','5000FCFA','+2000FCFA']);
 console.log('Snapchat+ annuel · vente 7 000, achat 5 000, bénéfice 2 000 au démarrage, aucun montant récurrent.');
 const month=String(new Date().getUTCMonth()+1).padStart(2,'0');
 assert.equal(await stats.getByRole('combobox',{name:'Mois',exact:true}).inputValue(),month);
 for(const width of [320,390,768,1440]) {
  await page.setViewportSize({width,height:900});
  assert.ok(await stats.isVisible());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Statistiques à '+width);
 }
 await page.setViewportSize({width:390,height:844});
 await navigateModule(page,'Abonnements');
 await panel.getByText('Chargement du registre…').waitFor({state:'hidden'});
 const after=await owner.rpc('jc_dashboard');assert.ifError(after.error);assert.equal(after.data.receivedAllTime,before.data.receivedAllTime);
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:900});
  assert.equal(await panel.isVisible(),true);
  assert.equal(await page.getByText('Autres registres et reprise des données').count(),0);
  assert.equal(await page.getByRole('navigation',{name:'Sections des abonnements'}).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Registre à '+width);
  if(width===320) {
   const tab=page.getByRole('navigation',{name:'Navigation rapide mobile'}).getByText('Abonnements',{exact:true});
   assert.ok(await tab.isVisible());
   assert.ok(await tab.evaluate(el=>el.offsetHeight<=parseFloat(getComputedStyle(el).lineHeight)+1),'Libellé Abonnements sur une ligne');
  }
 }
 await page.setViewportSize({width:390,height:844});
 await panel.getByLabel('Rechercher un abonnement').fill(name);
 await catalogCard.waitFor();
 await openCardAction(catalogCard,'Mettre à la corbeille');
 await confirmDialog(page,'Annuler');
 assert.equal(await catalogCard.isVisible(),true,'Cancellation must retain subscription');
 await openCardAction(catalogCard,'Mettre à la corbeille');
 await confirmDialog(page,'Mettre à la corbeille');
 await catalogCard.waitFor({state:'hidden'});
 await panel.getByLabel('Statut de l’abonnement').selectOption('trash');
 await catalogCard.getByRole('button',{name:new RegExp('^Restaurer '+name+' — Netflix')}).click();
 await confirmDialog(page,'Confirmer la restauration');
 await catalogCard.waitFor({state:'hidden'});
 await panel.getByLabel('Statut de l’abonnement').selectOption('all');
 await catalogCard.locator('button.jc-card-title-btn').click();
 await exactButton(detail,'Archiver cet abonnement').click();
 await confirmDialog(page,'Archiver l’abonnement');
 await catalogCard.waitFor({state:'hidden'});
 await panel.getByLabel('Statut de l’abonnement').selectOption('archived');
 await catalogCard.waitFor();
 assert.match(await catalogCard.textContent(),/Archivés/);
 await openCardAction(catalogCard,'Mettre à la corbeille');
 await confirmDialog(page,'Mettre à la corbeille');
 await catalogCard.waitFor({state:'hidden'});
 await panel.getByLabel('Statut de l’abonnement').selectOption('trash');
 await catalogCard.locator('button.jc-card-title-btn').click();
 await exactButton(detail,'Supprimer définitivement l’abonnement').click();
 const purgeDialog=page.locator('dialog.jc-confirm-dialog[open]');
 assert.ok(await exactButton(purgeDialog,'Supprimer définitivement').isDisabled());
 await purgeDialog.getByLabel('Tapez SUPPRIMER pour confirmer').fill('SUPPRIMER');
 await confirmDialog(page,'Supprimer définitivement');
 await catalogCard.waitFor({state:'hidden'});
 await panel.getByLabel('Statut de l’abonnement').selectOption('all');
 const manualCard=card.filter({hasText:'Service P0C CI'});
 await manualCard.waitFor();
 await openCardAction(manualCard,'Mettre à la corbeille');
 await confirmDialog(page,'Mettre à la corbeille');
 await manualCard.waitFor({state:'hidden'});
 await navigateModule(page,'Clients');
 const clientCard=page.locator('.manager-list article').filter({hasText:name});
 await clientCard.waitFor();
 await openCardAction(clientCard,'Archiver le client');
 await confirmDialog(page,'Archiver le client');
 await clientCard.waitFor({state:'hidden'});
 await exactButton(page,'Autres vues').click();
 await exactButton(page.getByRole('dialog',{name:'Choisir une vue clients'}),'Clients archivés').click();
 await clientCard.waitFor();
 await page.setViewportSize({width:1440,height:900});
 await exactButton(clientCard,'Désarchiver '+name).click();
 await confirmDialog(page,'Désarchiver le client');
 await clientCard.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Clients courants',exact:true}).click();
 await clientCard.waitFor();
 console.log('Archive: cancellation, logical removal, archive filter, customer restoration verified.');
 await page.setViewportSize({width:390,height:844});
 await navigateModule(page,'Catalogue');
 const totals=page.getByRole('group',{name:'Totaux du catalogue'}).locator('strong');
 await totals.filter({hasText:/^[0-9]+$/}).nth(3).waitFor();
 const beforeOffer=(await totals.allTextContents()).map(Number);
 assert.ok(beforeOffer.length===4 && beforeOffer.every(Number.isSafeInteger));
 const catalogueNav=page.getByRole('navigation',{name:'Vues du catalogue'});
 const allOffers=catalogueNav.getByRole('button',{name:'Toutes les offres',exact:true});
 const addOffer=catalogueNav.getByRole('button',{name:'Ajouter une offre',exact:true});
 const discountTab=catalogueNav.getByRole('button',{name:'Remises',exact:true});
 assert.deepEqual(await catalogueNav.getByRole('button').allTextContents(),
   ['Toutes les offres','Ajouter une offre','Remises']);
 assert.equal(await allOffers.getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('.jc-catalogue-advanced, .manager-price-drafts').count(),0);
 for (const width of [320,390,768,1440]) {
   await page.setViewportSize({width,height:844});
   assert.ok(await catalogueNav.evaluate(nav=>nav.scrollWidth<=nav.clientWidth+1));
   if(width<=768){
     const buttons=await catalogueNav.getByRole('button').evaluateAll(nodes=>
       nodes.map(b=>({top:b.offsetTop,height:b.offsetHeight,fits:b.scrollWidth<=b.clientWidth+1})));
     assert.equal(new Set(buttons.map(b=>b.top)).size,1,JSON.stringify({width,buttons}));
     assert.equal(new Set(buttons.map(b=>b.height)).size,1,JSON.stringify({width,buttons}));
     assert.ok(buttons.every(b=>b.fits && b.height>=44), JSON.stringify(buttons));
   }
 }
 await page.setViewportSize({width:390,height:844});
 await addOffer.click();
 const additions=page.getByRole('region',{name:'Ajout au catalogue de gestion'});
 await additions.waitFor();
 assert.equal(await additions.locator('form').count(),1);
 assert.equal(await totals.count(),0);
 assert.equal(await page.locator('.manager-catalogue-detail, .jc-offer-added-card').count(),0);
 assert.equal(await page.getByRole('region',{name:'Synchronisation JC Manager et JC Store'}).count(),0);
 let newOffer='Offre CI '+randomUUID().slice(0,8);
 await additions.getByLabel('Nom de l’offre').fill(newOffer);
 // This fixture must publish precisely two manually priced durations.
 const automatic=additions.getByRole('checkbox',{name:/^Recalculer automatiquement les tarifs/});
 assert.ok(await automatic.isChecked());
 await automatic.uncheck();
 await additions.getByLabel('Tarif 1 mois',{exact:true}).fill('1500');
 await additions.getByLabel('Tarif 3 mois',{exact:true}).fill('4000');
 assert.equal(await additions.getByLabel('Tarif 6 mois',{exact:true}).inputValue(),'');
 const pub=additions.locator('form').first();
 await pub.getByLabel('Description publique').fill('Description publique de recette CI.');
 const logoFixture={name:'logo-ci.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=','base64')};
 await pub.getByLabel('Logo du produit').setInputFiles(logoFixture);
 await pub.getByRole('img',{name:'Aperçu du logo'}).waitFor();
 assert.equal(await pub.getByRole('button',{name:'Publier sur JC Store'}).isDisabled(),true);
 await pub.getByRole('checkbox',{name:/^Je confirme les droits de vente/}).check();
 await pub.getByRole('button',{name:'Publier sur JC Store'}).click();
 await confirmDialog(page,'Publier sur JC Store');
 // Publication returns to the single inventory with fresh counts.
 await page.getByText('« '+newOffer+' » publiée sur JC Store.',{exact:true}).waitFor();
 assert.equal(await allOffers.getAttribute('aria-pressed'),'true');
 assert.equal(await additions.count(),0);
 await page.getByRole('region',{name:'Synchronisation JC Manager et JC Store'}).waitFor();
 assert.deepEqual((await totals.allTextContents()).map(Number),
   [beforeOffer[0]+1,beforeOffer[1]+2,beforeOffer[2]+1,beforeOffer[3]]);
 await page.getByLabel('Filtrer les références').selectOption('added');
 await page.getByLabel('Rechercher une référence').fill(newOffer);
 const created=page.locator('.manager-catalogue-detail').filter({hasText:newOffer});
 assert.equal(await created.count(),1);
 assert.equal(await page.getByRole('button',{name:'Modifier '+newOffer,exact:true}).count(),1);
 await created.locator('summary').click();
 assert.equal(await created.locator('tbody tr').count(),2);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.getByRole('button',{name:'Modifier '+newOffer,exact:true}).click();
 const customEditor=page.locator('dialog.jc-catalogue-editor');
 await customEditor.getByLabel('Description publique').waitFor();
 await customEditor.getByRole('img',{name:'Aperçu du logo'}).waitFor();
 assert.equal(await customEditor.getByLabel('Description publique').inputValue(),'Description publique de recette CI.');
 for (const months of [1,3,6,12,24]) {
   await customEditor.getByLabel('Tarif '+months+' mois',{exact:true}).waitFor();
 }
 assert.ok(await customEditor.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 const oneMonth=customEditor.getByLabel('Tarif 1 mois',{exact:true});
 assert.equal(await oneMonth.inputValue(),'1500');
 newOffer+=' Plus';
 await customEditor.getByLabel('Nom de l’offre').fill(newOffer);
 await customEditor.getByLabel('Catégorie').selectOption('music');
 await customEditor.getByRole('checkbox').check();
 await oneMonth.fill('1700');
 const updateOffer=customEditor.getByRole('button',{name:'Mettre à jour la publication'});
 assert.ok(await updateOffer.isDisabled());
 await customEditor.getByRole('checkbox').check();
 const editRequest=page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/rpc/jc_update_manager_offer_v4'));
 await updateOffer.click();
 await confirmDialog(page,'Publier');
 const editCall=await editRequest;
 const editArgs=editCall.postDataJSON();
 const editResponse=await editCall.response();
 assert.ok(editResponse);
 if(!editResponse.ok()){
   const {code,message}=await editResponse.json();
   assert.fail('Mise à jour de l’offre CI refusée '+code+' '+message);
 }
 assert.equal(await editResponse.json(),editArgs.p_id);
 assert.ok(await customEditor.isVisible(),'La confirmation doit laisser la fiche ouverte');
 await customEditor.getByText('Offre publiée sur JC Store.',{exact:true}).waitFor();
 await customEditor.getByRole('heading',{name:newOffer,exact:true}).waitFor();
 assert.notEqual(editArgs.p_expected.name,newOffer);
 const staleEdit=await owner.rpc('jc_update_manager_offer_v4',editArgs);
 assert.equal(staleEdit.status,409,JSON.stringify(staleEdit.error));
 assert.equal(staleEdit.error?.message,'Offer changed');
 const currentOffer={name:newOffer,category:'music',formulas:[{months:1,price:1700},{months:3,price:4000}],content:editArgs.p_expected.content};
 assert.equal((await owner.rpc('jc_update_manager_offer_v4',{...editArgs,p_expected:currentOffer,p_formulas:[]})).error?.message,'Invalid offer');
 const guest=createClient(settings.API_URL,settings.ANON_KEY,opts);
 const editCurrent={...editArgs,p_expected:currentOffer};
 assert.equal((await guest.rpc('jc_update_manager_offer_v4',editCurrent)).error?.code,'42501');
 const publicOffer=async()=>{
   const result=await guest.rpc('jc_public_manager_offers_v2');
   assert.ifError(result.error);
   return result.data.find(o=>o.id===editArgs.p_id);
 };
 const updated=await publicOffer();
 assert.equal(updated.name,newOffer);
 assert.equal(updated.category,'music');
 assert.deepEqual(updated.formulas.map(f=>f.price),[1700,4000]);
 const invalidPrices=[
   [[1,1200],[1,1100]], [[2,1100]], [[3,-1]], [[12,12.5]], [[24,0]]
 ];
 for(const prices of invalidPrices){
   const response=await owner.rpc('jc_update_manager_offer_v4',{
     ...editCurrent,p_formulas:prices.map(([months,price])=>({months,price}))
   });
   assert.match(response.error?.message??'',/Duplicate duration|Invalid formula/);
 }
 const unconfirmed=await owner.rpc('jc_update_manager_offer_v4',{...editCurrent,p_confirmed:false});
 assert.equal(unconfirmed.error?.message,'Explicit confirmation required');
 const single=[{months:3,price:4000}];
 assert.ifError((await owner.rpc('jc_update_manager_offer_v4',{...editCurrent,p_formulas:single})).error);
 assert.deepEqual((await publicOffer()).formulas.map(f=>f.months),[3]);
 const retired=await owner.from('jc_prices').select('active,unit_price')
   .eq('product_id',editArgs.p_id).eq('duration','1 mois').single();
 assert.ifError(retired.error);
 assert.deepEqual(retired.data,{active:false,unit_price:1700});
 assert.ifError((await owner.rpc('jc_update_manager_offer_v4',{...editArgs,p_expected:{...currentOffer,formulas:single}})).error);
 assert.deepEqual((await publicOffer()).formulas.map(f=>f.price),[1700,4000]);
 assert.deepEqual((await totals.allTextContents()).map(Number),
   [beforeOffer[0]+1,beforeOffer[1]+2,beforeOffer[2]+1,beforeOffer[3]]);
 await customEditor.getByRole('button',{name:'Fermer la fiche',exact:true}).click();
 await customEditor.waitFor({state:'detached'});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));

 // Une fiche historique s’ouvre directement, sans sélection redondante.
 await page.getByLabel('Filtrer les références').selectOption('all');
 await page.getByLabel('Rechercher une référence').fill('Netflix');
 const editNetflix=page.getByRole('button',{name:'Modifier Netflix Premium UHD 4K',exact:true});
 for (const width of [320,390,768,1440]) {
  await page.setViewportSize({width,height:844});
  await editNetflix.click();
  const editor=page.getByRole('dialog',{name:'Modifier Netflix Premium UHD 4K',exact:true});
  const basePrice=editor.getByLabel('Tarif de base (FCFA)',{exact:true});
  await basePrice.waitFor();
  assert.equal(await editor.getByRole('combobox').count(),0);
  const prior=await basePrice.inputValue();
  assert.ok(Number(prior)>0);
  await basePrice.fill(String(Number(prior)+100));
  await editor.getByText('Modifié',{exact:true}).first().waitFor();
  assert.ok(await editor.getByRole('button',{name:'Publier et synchroniser sur JC Store'}).isDisabled());
  const bounds=await editor.boundingBox();
  assert.ok(bounds && Math.abs(bounds.x+bounds.width-width)<=2);
  assert.ok(Math.abs(bounds.width-(width<768?width:600))<=2);
  assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(width===390) await page.keyboard.press('Escape');
  else await editor.getByRole('button',{name:'Fermer la fiche',exact:true}).click();
  await editor.waitFor({state:'detached'});
 }
 await page.setViewportSize({width:390,height:844});
 // Global discounts and per-offer overrides are still reachable, without publishing.
 await discountTab.click();
 const discounts=page.getByRole('region',{name:'Gestion des pourcentages à 3 et 6 mois'});
 await discounts.getByLabel('Remise globale 3 mois (%)').fill('7');
 await discounts.getByLabel('Remise globale 6 mois (%)').fill('13');
 await discounts.getByRole('button',{name:'Appliquer à toutes les offres',exact:true}).click();
 const netflix3=discounts.getByLabel('Remise 3 mois pour Netflix Premium UHD 4K',{exact:true});
 const netflix6=discounts.getByLabel('Remise 6 mois pour Netflix Premium UHD 4K',{exact:true});
 assert.equal(await netflix3.inputValue(),'7');
 assert.equal(await netflix6.inputValue(),'13');
 await netflix3.fill('8');
 assert.equal(await netflix3.inputValue(),'8');
 assert.ok(await discounts.getByRole('button',{name:'Appliquer et synchroniser sur JC Store'}).isDisabled());
 await allOffers.click();
 await addOffer.click();
 await additions.waitFor();
 assert.equal(await additions.getByText(newOffer,{exact:true}).count(),0);
 assert.equal(await page.locator('.jc-offer-added-card, .jc-catalogue-edit-action').count(),0);
 // A private draft must also return to the list, without appearing in the public projection.
 const draftName='Brouillon CI '+randomUUID().slice(0,8);
 await additions.getByLabel('Nom de l’offre').fill(draftName);
 await automatic.uncheck();
 await additions.getByLabel('Tarif 1 mois',{exact:true}).fill('2500');
 await pub.getByLabel('Description publique').fill('Offre de test en brouillon uniquement.');
 await pub.getByLabel('Logo du produit').setInputFiles(logoFixture);
 await pub.getByRole('img',{name:'Aperçu du logo'}).waitFor();
 await pub.getByRole('button',{name:'Enregistrer le brouillon',exact:true}).click();
 await page.getByText('« '+draftName+' » enregistrée en brouillon dans JC Manager.',{exact:true}).waitFor();
 assert.equal(await allOffers.getAttribute('aria-pressed'),'true');
 assert.deepEqual((await totals.allTextContents()).map(Number),
   [beforeOffer[0]+2,beforeOffer[1]+3,beforeOffer[2]+1,beforeOffer[3]+1]);
 const draftRow=page.locator('.manager-catalogue-detail').filter({hasText:draftName});
 await draftRow.getByText(/Non publiée/).waitFor();
 const publicList=await guest.rpc('jc_public_manager_offers_v2');
 assert.ifError(publicList.error);
 assert.ok(!publicList.data.some(item=>item.name===draftName));
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 console.log('Catalogue : trois onglets, publication et brouillon, édition directe et remises validés.');

 const storePage=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
 await storePage.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===uiOrigin||u.protocol==='data:')return route.continue();if(u.origin!==projectOrigin)return route.abort();return route.fulfill({response:await route.fetch({url:settings.API_URL+u.pathname+u.search,maxRedirects:0})})});
 await storePage.goto(uiOrigin+'/');
 await storePage.getByLabel('Rechercher dans le catalogue').fill(newOffer);
 const productCard=storePage.locator('.store-product').filter({hasText:newOffer});
 await productCard.waitFor();
 await productCard.getByRole('img',{name:'Logo du produit'}).waitFor();
 await productCard.getByRole('button',{name:'Voir l’offre'}).click();
 const productDialog=storePage.locator('dialog[aria-labelledby="product-title"]');
 await productDialog.getByRole('radio',{name:/3 mois/}).check();
 await productDialog.getByRole('button',{name:'Ajouter au panier'}).click();
 await storePage.locator('dialog[aria-labelledby="cart-title"]').getByText(/4[\s\u00a0\u202f]000/).first().waitFor();
 await checkQuotedTotal(storePage, 4000);
 // Drain in-flight RPC handlers before disposing their response objects.
 await storePage.unrouteAll({behavior:'wait'});
 await storePage.close();
 // Promotions E2E: use the published synthetic product, never production or a real payment.
 const quickNav=page.getByRole('navigation',{name:'Navigation rapide mobile'});
 for(const shortcut of ['Abonnements','Mails','Clients','Stats','Plus'])await exactButton(quickNav,shortcut).waitFor();
 await exactButton(quickNav,'Plus').click();
 const mobileModules=page.getByRole('dialog',{name:'Tous les modules JC Manager',exact:true});
 assert.deepEqual(await mobileModules.getByRole('group').evaluateAll(groups=>groups.map(g=>g.getAttribute('aria-label'))),['Pilotage','Gestion commerciale','Administration']);
 assert.equal(await mobileModules.getByRole('button',{name:/^(Comptes & mails|Statistiques)$/}).count(),0);
 assert.deepEqual(await mobileModules.getByRole('group',{name:'Pilotage',exact:true}).getByRole('button').allTextContents(),['Bilan des abonnements']);
 for(const label of ['Vue d’ensemble','Priorités','Commandes','Règlements','Finance']) assert.equal(await mobileModules.getByRole('button',{name:label,exact:true}).count(),0);
 await mobileModules.getByRole('group',{name:'Gestion commerciale',exact:true}).getByRole('button',{name:'Promotions',exact:true}).click();
 assert.equal(new URL(page.url()).hash,'#promotions');
 await page.getByRole('heading',{name:'Promotions',exact:true,level:1}).waitFor();
 assert.equal(await mobileModules.count(),0);
 assert.equal(await page.getByRole('navigation',{name:'Vues du catalogue'}).count(),0);
 // Le titre précède le contrôle de rôle et le chargement des campagnes.
 const promoPanel=page.getByRole('region',{name:'Gestion des promotions'});
 const campaigns=promoPanel.getByRole('heading',{name:/^Campagnes \(\d+\)$/});
 await campaigns.waitFor();
 await page.reload();
 assert.equal(new URL(page.url()).hash,'#promotions');
 await page.getByRole('heading',{name:'Promotions',exact:true,level:1}).waitFor();
 await campaigns.waitFor();
 await promoPanel.getByRole('button',{name:'Créer une promotion',exact:true}).click();
 const promoName='Promotion CI '+randomUUID().slice(0,8);
 await promoPanel.getByLabel('Nom de la campagne').fill(promoName);
 await promoPanel.getByRole('button',{name:'Pourcentage global (%)',exact:true}).click();
 await promoPanel.getByLabel('Pourcentage de réduction (%)',{exact:true}).fill('20');
 await promoPanel.getByLabel('Rechercher une offre').fill(newOffer);
 await promoPanel.getByRole('checkbox',{name:new RegExp(newOffer+' · 3 mois')}).check();
 await promoPanel.getByRole('checkbox',{name:'Activer ou programmer la campagne'}).check();
 assert.equal(await promoPanel.getByRole('checkbox',{name:/Je confirme les prix/}).count(),0);
 assert.equal(await promoPanel.getByRole('button',{name:'Enregistrer la campagne'}).isEnabled(),true);
 await promoPanel.getByRole('button',{name:'Enregistrer la campagne'}).click();
 const promoCard=promoPanel.locator('.manager-list article').filter({hasText:promoName});
 await promoCard.waitFor();
 assert.equal((await owner.rpc('jc_update_manager_offer_v4',{
   ...editArgs,p_expected:currentOffer,p_formulas:[{months:1,price:1700}]
 })).error?.message,'Promotion in progress');
 for (const change of [{p_publish:false},{p_formulas:[{months:1,price:1700},{months:3,price:4400}]}]){
   const blocked=await owner.rpc('jc_update_manager_offer_v4',{...editCurrent,...change});
   assert.equal(blocked.error?.message,'Promotion in progress');
 }
 assert.deepEqual((await publicOffer()).formulas.map(f=>f.price),[1700,4000]);
 await promoCard.locator('summary').filter({hasText:'Options avancées'}).click();
 assert.equal(await promoCard.getByRole('button',{name:'Statistiques',exact:true}).count(),0);
 await promoCard.getByRole('button',{name:'Historique',exact:true}).waitFor();
 const promoStore=await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
 await promoStore.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===uiOrigin||u.protocol==='data:')return route.continue();if(u.origin!==projectOrigin)return route.abort();return route.fulfill({response:await route.fetch({url:settings.API_URL+u.pathname+u.search,maxRedirects:0})})});
 await promoStore.goto(uiOrigin+'/');
 await promoStore.getByLabel('Rechercher dans le catalogue').fill(newOffer);
 await promoStore.getByRole('button',{name:'Promotions',exact:true}).click();
 const promoted=promoStore.locator('.store-product').filter({hasText:newOffer});
 await promoted.getByText(promoName,{exact:false}).waitFor();
 await promoted.getByText(/3[\s\u00a0\u202f]200/).first().waitFor();
 await promoted.getByRole('button',{name:'Voir l’offre'}).click();
 await promoStore.locator('dialog[aria-labelledby="product-title"]').getByRole('button',{name:'Ajouter au panier'}).click();
 const promoCart=promoStore.locator('dialog[aria-labelledby="cart-title"]');
 await promoCart.getByText(/3[\s\u00a0\u202f]200/).first().waitFor();
 await checkQuotedTotal(promoStore, 3200);
 await page.setViewportSize({width:1440,height:900});
 await promoCard.getByRole('button',{name:'Désactiver',exact:true}).click();
 await confirmDialog(page,'Désactiver la campagne');
 await promoCard.getByText(/Désactivée/).waitFor();
 await promoStore.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await promoCart.getByRole('button',{name:'Confirmer les nouveaux tarifs'}).waitFor();
 await promoCart.getByText(/4[\s\u00a0\u202f]000/).first().waitFor();
 assert.equal(await promoCart.getByRole('radio').count(),0);
 assert.equal(await promoCart.getByRole('link', {name:'Continuer sur WhatsApp'}).count(), 0);
 await promoStore.unrouteAll({behavior:'wait'});await promoStore.close();
 console.log('Promotions : création mobile, filtre Store desktop, panier réduit, désactivation et confirmation du nouveau prix validés.');
 await navigateModule(page,'Abonnements');
 await openEditor.click();
 await panel.getByLabel('Offre du catalogue (facultatif)',{exact:true}).locator('option').filter({hasText:newOffer}).waitFor({state:'attached'});
 // Le catalogue arrive avant les recherches différées du registre et des clients.
 // Vérifier les deux résultats avant de retirer les routes de test.
 await panel.locator('.jc-results-meta').waitFor({state:'attached'});
 await select.locator('option:not([value=""])').first().waitFor({state:'attached'});
 assert.ok(await select.isEnabled(),'La liste des clients doit être prête dans le dernier formulaire');
 console.log('Catalogue: internal offer creation and subscription selection passed.');
 console.log('P3: section separation and focused editor at 320/390/768/1440px');
 assert.deepEqual(errors,[]);
 console.log('P0-C : création, activation, renouvellement, recherche, historique, persistance et responsive 320/390/768/1440 validés.');
}catch(e){console.error('P0-C UI diagnostic:',await pageDiagnostic(browser));throw e}finally{
 // Await any pending RPC responses before disposing their local browser contexts.
 for (const context of browser.contexts()) {
  for (const tab of context.pages()) await tab.unrouteAll({behavior:'wait'});
 }
 await browser.close();
}
async function pageDiagnostic(browser){const p=browser.contexts()[0]?.pages()[0];if(!p)return {};return p.evaluate(()=>({selects:[...document.querySelectorAll('[aria-label="Registre canonique V2"] select')].map(s=>({id:s.id,name:s.getAttribute('aria-label'),disabled:s.disabled,count:s.options.length})),alerts:[...document.querySelectorAll('[aria-label="Registre canonique V2"] [role="alert"]')].map(x=>x.textContent)})).catch(()=>({unavailable:true}))}
