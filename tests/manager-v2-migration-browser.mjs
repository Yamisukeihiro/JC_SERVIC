import {navigateModule} from './manager-navigation.cjs';
// P0-D end-to-end acceptance, on the disposable local Supabase stack only.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const settings=JSON.parse(execFileSync('supabase',['status','--output','json'],{encoding:'utf8'}));
assert.equal(settings.API_URL,'http://127.0.0.1:54321');
const db=new URL(settings.DB_URL);
assert.equal(db.hostname,'127.0.0.1');assert.equal(db.port,'54322');
const sql=q=>execFileSync('psql',[settings.DB_URL,'-v','ON_ERROR_STOP=1','-c',q],{stdio:'pipe'});
sql("notify pgrst, 'reload schema'");
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(settings.API_URL,settings.SERVICE_ROLE_KEY,opts);
const email='p0d-'+randomUUID()+'@example.invalid',password=randomUUID();
const created=await admin.auth.admin.createUser({email,password,email_confirm:true});
assert.ifError(created.error);const id=created.data.user.id;assert.match(id,/^[0-9a-f-]{36}$/);
sql(`insert into jc_private.staff(user_id,role) values('${id}','owner');update jc_private.manager_access set mode='owner_only',owner_id='${id}'`);
const owner=createClient(settings.API_URL,settings.ANON_KEY,opts);
assert.ifError((await owner.auth.signInWithPassword({email,password})).error);
let ready=false;
for(let i=0;i<20;i++){const r=await owner.rpc('jc_list_subscriptions_v2',{p_query:'',p_status:'all',p_offset:0});if(!r.error){ready=true;break}if(r.error.code!=='PGRST202')throw Error(r.error.message);await new Promise(r=>setTimeout(r,500))}
assert.ok(ready,'Read API unavailable');

const origin='http://127.0.0.1:4175',apiOrigin='https://iuhepuyfkplgznrqmxyn.supabase.co';
const browser=await chromium.launch({headless:true});
const date=(delta)=>new Date(Date.now()+delta*86400000).toISOString().slice(0,10);
try {
 for(const width of [390,1440]){
  const name='Migration CI '+randomUUID().slice(0,8),customer=randomUUID(),legacy=randomUUID(),first=randomUUID(),second=randomUUID();
  assert.ifError((await owner.rpc('jc_create_customer_v2',{p_id:customer,p_name:name,p_phone:null})).error);
  const backup={version:1,clients:[{id:legacy,name,phone:'',note:''}],sales:[
   {id:first,clientId:legacy,offer:'Service migration CI',amount:3000,paid:3000,startsOn:date(-60),due:date(-30)},
   {id:second,clientId:legacy,offer:'Service migration CI',amount:3000,paid:0,startsOn:date(-30),due:date(2),renewalOf:first}
  ]};
  const before=await owner.rpc('jc_dashboard');assert.ifError(before.error);
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // Simulated browser notifications only. Never dispatch an OS or customer notification.
  await page.addInitScript(()=>{
   window.__jcNotice={permission:'default',answer:'denied',calls:[],requests:0};
   class TestNotification {
    static get permission(){return window.__jcNotice.permission}
    static async requestPermission(){window.__jcNotice.requests++;return window.__jcNotice.permission=window.__jcNotice.answer}
    constructor(title,options){window.__jcNotice.calls.push({title,body:options.body,tag:options.tag})}
   }
   Object.defineProperty(window,'Notification',{configurable:true,value:TestNotification});
  });

  await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin===origin||u.protocol==='data:')return route.continue();if(u.origin!==apiOrigin)return route.abort();return route.fulfill({response:await route.fetch({url:settings.API_URL+u.pathname+u.search,maxRedirects:0})})});
  await page.goto(origin+'/manager/');
  await page.getByLabel('Adresse e-mail').fill(email);await page.getByLabel('Mot de passe').fill(password);await page.getByRole('button',{name:'Se connecter',exact:true}).click();
  await page.getByRole('heading',{name:width<=768?"Abonnements":"Vue d'ensemble",exact:true,level:1}).waitFor();
  await navigateModule(page,'Abonnements');
  const sections=page.getByRole('navigation',{name:'Sections des abonnements'});
  await sections.getByRole('button',{name:'Reprise des données',exact:true}).click();
  const migration=page.getByRole('region',{name:'Rapprochement des anciens abonnements'});
  await migration.getByLabel('Choisir une sauvegarde locale JSON').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await migration.getByText('2 période(s) · 2 à vérifier',{exact:true}).waitFor();
  for(const [i,legacyId] of [first,second].entries()){
   const row=migration.locator('article').filter({hasText:legacyId.slice(0,8)}).filter({hasText:i?'Renouvellement de':'Première période connue'}); 
   await row.getByRole('button',{name:'Vérifier cette période locale'}).click();
   const form=migration.getByRole('region',{name:'Confirmation de reprise locale'});
   const select=form.getByRole('combobox',{name:'Contact de reprise locale'});
   await select.locator('option[value="'+customer+'"]').waitFor({state:'attached'});
   await select.selectOption(customer);
   await form.getByRole('checkbox',{name:'Je confirme que cette période a réellement été activée.'}).check();
   await form.getByRole('checkbox',{name:'J’ai vérifié le contact et les dates. Aucun règlement ne sera repris.'}).check();
   await form.getByRole('button',{name:'Confirmer la période locale'}).click();
   await row.getByText('Reprise confirmée',{exact:true}).waitFor();
  }
  const result=await owner.rpc('jc_list_subscriptions_v2',{p_query:'',p_status:'all',p_offset:0,p_customer:customer});assert.ifError(result.error);assert.equal(result.data.count,1);
  const sid=result.data.rows[0].id;
  const detail=await owner.rpc('jc_subscription_detail_v2',{p_subscription:sid,p_offset:0});assert.ifError(detail.error);assert.equal(detail.data.count,2);
  assert.equal(detail.data.periods[0].previous_period_id,detail.data.periods[1].id);
  await sections.getByRole('button',{name:'Registre V2',exact:true}).click();
  const register=page.getByRole('region',{name:'Registre canonique V2'});
  await register.getByRole('button',{name:'Actualiser',exact:true}).click();
  await register.getByLabel('Rechercher dans V2').fill(name);
  const card=register.locator('article.jc-subscription-card').filter({hasText:name});
  await card.getByRole('button',{name:'Renouveler',exact:true}).click();
  await register.getByRole('button',{name:'Créer la nouvelle période'}).click();
  await card.getByRole('button',{name:'Consulter la fiche'}).click();
  await register.getByRole('heading',{name:'Historique des périodes (3)',exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow at '+width);
  const after=await owner.rpc('jc_dashboard');assert.ifError(after.error);assert.equal(after.data.receivedAllTime,before.data.receivedAllTime);

  const detailRegion=register.getByRole('region',{name:'Fiche abonnement V2'});
  const activePeriod=detailRegion.locator('article').filter({hasText:date(-30)+' — '+date(2)});
  const downloadPromise=page.waitForEvent('download');
  await activePeriod.getByRole('button',{name:'Ajouter un rappel au calendrier'}).click();
  const download=await downloadPromise;assert.match(download.suggestedFilename(),/^jc-echeance-.*\.ics$/);
  const ics=await download.path();
  const calendar=(await import('node:fs/promises')).readFile;
  const text=await calendar(ics,'utf8');assert.match(text,/TRIGGER:-P3D/);assert.ok(!text.includes(name));
  await activePeriod.getByRole('button',{name:'Gérer les règlements de cette période'}).click();
  const finance=detailRegion.getByRole('region',{name:'Règlements de la période'});
  await finance.getByLabel('Montant reçu V2 (FCFA)').fill('3000');
  await finance.getByLabel('Référence du règlement V2').fill('CI-'+randomUUID());
  await finance.getByLabel('Montant à affecter (FCFA)').fill('3000');
  await finance.getByRole('checkbox',{name:'Je confirme le règlement réellement reçu et son affectation.'}).check();
  await finance.getByRole('button',{name:'Enregistrer l’affectation V2'}).click();
  await finance.getByRole('button',{name:'Corriger ce règlement'}).waitFor();
  await finance.getByRole('button',{name:'Corriger ce règlement'}).click();
  await finance.getByLabel('Motif de correction V2').fill('Erreur de saisie CI');
  await finance.getByRole('button',{name:'Confirmer la correction V2'}).click();
  await finance.getByText('Neutralisée : Erreur de saisie CI',{exact:true}).waitFor();
  assert.match(await finance.textContent(),/Montant vérifié affecté :\s*0 FCFA/);

  await finance.getByLabel('Montant reçu V2 (FCFA)').fill('3000');
  await finance.getByLabel('Référence du règlement V2').fill('CI-REF-'+randomUUID());
  await finance.getByLabel('Montant à affecter (FCFA)').fill('3000');
  await finance.getByRole('checkbox',{name:'Je confirme le règlement réellement reçu et son affectation.'}).check();
  await finance.getByRole('button',{name:'Enregistrer l’affectation V2'}).click();
  const activeReceipt=finance.locator('article').filter({hasText:'CI-REF-'});
  await activeReceipt.getByRole('button',{name:'Annuler cette affectation'}).click();
  await finance.getByLabel('Motif d’annulation de l’affectation').fill('Affectation incorrecte CI');
  await finance.getByRole('button',{name:'Confirmer l’annulation'}).click();
  await activeReceipt.getByText('Affectation annulée : Affectation incorrecte CI',{exact:true}).waitFor();
  await activeReceipt.getByRole('button',{name:'Constater un remboursement'}).click();
  await finance.getByLabel('Montant remboursé (FCFA)').fill('1000');
  await finance.getByLabel('Référence du remboursement').fill('CI-OUT-'+randomUUID());
  await finance.getByLabel('Motif du remboursement').fill('Remboursement constaté CI');
  await finance.getByRole('checkbox',{name:'Je confirme que le remboursement a déjà été effectué.'}).check();
  await finance.getByRole('button',{name:'Enregistrer le remboursement'}).click();
  await activeReceipt.getByText(/Remboursé sur le reçu/).waitFor();
  assert.match(await activeReceipt.textContent(),/1\s?000 FCFA/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Financial UI overflow at '+width);
  console.log('P1 receipt, correction and calendar reminder verified at '+width+'px');
  await detailRegion.getByRole('button',{name:'Fermer la fiche',exact:true}).click();
  await detailRegion.waitFor({state:'hidden'});
  if(width<=768){
   await page.getByRole('navigation',{name:'Navigation rapide mobile'}).getByRole('button',{name:'Échéances',exact:true}).click();
   assert.equal(await register.getByRole('combobox',{name:'Statut V2',exact:true}).inputValue(),'due_soon');
   await page.getByText('Changez d’espace après avoir enregistré vos modifications.',{exact:true}).waitFor();
   const nav=page.getByRole('navigation',{name:'Navigation rapide mobile'});
   const status=register.getByRole('combobox',{name:'Statut V2',exact:true});
   await status.selectOption('all');
   await nav.locator('button[aria-pressed="true"]').filter({hasText:'Abonnements'}).waitFor();
   await nav.getByRole('button',{name:'Échéances',exact:true}).click();
   assert.equal(await status.inputValue(),'due_soon');
   await page.setViewportSize({width:1440,height:900});
  }
  await navigateModule(page,"Vue d'ensemble");
  const dashboard=page.getByRole('region',{name:'Tableau de bord des abonnements V2'});
  assert.equal(await page.locator('#jc-legacy-overview').isVisible(),false);
  await page.getByRole('button',{name:'Afficher les indicateurs historiques Store et Manager'}).click();
  assert.equal(await page.locator('#jc-legacy-overview').isVisible(),true);
  await page.getByRole('button',{name:'Masquer les indicateurs historiques'}).click();
  await dashboard.getByRole('heading',{name:'Suivi des accès'}).waitFor();
  const stats=await owner.rpc('jc_dashboard_v2');assert.ifError(stats.error);assert.ok(stats.data.counts.due_soon>=1);
  await dashboard.getByRole('heading',{name:'Rappels à traiter'}).waitFor();
  const activeCard=dashboard.locator('article.manager-card').filter({hasText:'À renouveler sous 7 jours'});
  assert.equal(await activeCard.locator('strong').textContent(),stats.data.counts.due_soon.toLocaleString('fr-FR'));

  assert.equal(await page.evaluate(()=>window.__jcNotice.calls.length),0);
  await dashboard.getByRole('button',{name:'Activer les alertes de cet appareil'}).click();
  await dashboard.getByText('Autorisation non accordée. Les rappels calendrier restent disponibles.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__jcNotice.calls.length),0);
  await page.evaluate(()=>{window.__jcNotice.answer='granted';localStorage.setItem('jc-v2-reminder-last','2000-01-01')});
  await dashboard.getByRole('button',{name:'Activer les alertes de cet appareil'}).click();
  await page.waitForFunction(()=>window.__jcNotice.calls.length===1&&localStorage.getItem('jc-v2-reminder-last')!=='2000-01-01');
  const notification=await page.evaluate(()=>window.__jcNotice.calls[0]);
  assert.deepEqual(notification,{title:'JC Manager — échéances à traiter',body:'Consultez votre tableau de bord sécurisé.',tag:'jc-v2-reminders'});
  assert.ok(!JSON.stringify(notification).includes(name));
  const update=page.waitForResponse(r=>r.url().includes('/rest/v1/rpc/jc_dashboard_v2')&&r.ok());
  await dashboard.getByRole('button',{name:'Actualiser les indicateurs'}).click();
  await update;
  await dashboard.getByRole('heading',{name:'Rappels à traiter'}).waitFor();
  assert.equal(await page.evaluate(()=>window.__jcNotice.calls.length),1,'Duplicate daily alert');
  await dashboard.getByRole('button',{name:'Désactiver les alertes de cet appareil'}).click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('jc-v2-device-reminders')),null);
  console.log('P2 simulated permission, privacy, daily deduplication and opt-out verified at '+width+'px');
  await dashboard.getByRole('button',{name:'Traiter les échéances'}).click();
  await register.getByRole('combobox',{name:'Statut V2',exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'Registre canonique V2',exact:true}).count(),1,'Canonical register must not be duplicated after navigation');
  assert.equal(await register.getByRole('combobox',{name:'Statut V2',exact:true}).count(),1,'Status filter must be unique');
  assert.equal(await register.getByRole('combobox',{name:'Statut V2',exact:true}).inputValue(),'due_soon');
  await register.locator('article.jc-subscription-card').filter({hasText:name}).waitFor();
  await navigateModule(page,"Vue d'ensemble");
  await navigateModule(page,'Finance');
  const reconciliation=page.getByRole('region',{name:'Rapprochement financier V2'});
  await reconciliation.getByRole('heading',{name:'Suivi financier — sources distinctes'}).waitFor();
  assert.match(await reconciliation.textContent(),/absence d’affectation ne prouve pas un impayé/);
  await page.setViewportSize({width:768,height:900});
  await page.getByRole('heading',{name:'Abonnements',exact:true,level:1}).waitFor();
  assert.equal(await reconciliation.isVisible(),false);
  assert.equal(new URL(page.url()).hash,'#abonnements');
  console.log('P1 dashboard, reminder filters and financial reconciliation validated at '+width+'px');
  assert.deepEqual(errors,[]);
  console.log('P0-D local import and renewal validated at '+width+'px');
  await page.close();
 }
}finally{await browser.close()}
