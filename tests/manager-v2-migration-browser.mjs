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
 // Only the +3 day client should appear in alerts. The +1 day contact was
 // confirmed today and the +2 day subscription is renewed in the UI below.
 const dueName='Relance CI '+randomUUID().slice(0,8),handledName='Contact CI '+randomUUID().slice(0,8);
 for(const [clientName,days] of [[handledName,1],[dueName,3]]){
  const cid=randomUUID(),subscription=randomUUID(),period=randomUUID();
  assert.ifError((await owner.rpc('jc_create_customer_v2',{p_id:cid,p_name:clientName,p_phone:null})).error);
  assert.ifError((await owner.rpc('jc_create_subscription_v2',{
   p_id:subscription,p_period:period,p_customer:cid,p_label:'Service relance CI',
   p_start:date(-14),p_end:date(days),p_product:null,p_duration:null,p_expected_price:null,
   p_email:null,p_note:null
  })).error);
  assert.ifError((await owner.rpc('jc_activate_period_v2',{p_period:period})).error);
  if(days===1)assert.ifError((await owner.rpc('jc_set_contact_day_v2',{
   p_id:subscription,p_period:period,p_day:date(0),p_done:true
  })).error);
 }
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
  await page.getByRole('heading',{name:width<=768?"Abonnements":"Échéances",exact:true,level:1}).waitFor();
  await navigateModule(page,'Paramètres');
  await page.locator('.jc-import-backup > summary').click();
  const migration=page.getByRole('region',{name:'Rapprochement des anciens abonnements'});
  await migration.getByLabel('Choisir une sauvegarde locale JSON').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await migration.getByText('2 période(s) · 2 à vérifier',{exact:true}).waitFor();
  assert.doesNotMatch(await migration.innerText(), /règlement|paiement|justificatif/i);
  for(const [i,legacyId] of [first,second].entries()){
   const row=migration.locator('article').filter({hasText:legacyId.slice(0,8)}).filter({hasText:i?'Renouvellement de':'Première période connue'}); 
   await row.getByRole('button',{name:'Vérifier cette période locale'}).click();
   const form=migration.getByRole('region',{name:'Confirmation de reprise locale'});
   const select=form.getByRole('combobox',{name:'Contact de reprise locale'});
   await select.locator('option[value="'+customer+'"]').waitFor({state:'attached'});
   await select.selectOption(customer);
   await form.getByRole('checkbox',{name:'Je confirme que cette période a réellement été activée.'}).check();
   await form.getByRole('checkbox',{name:'J’ai vérifié le contact et les dates.'}).check();
   await form.getByRole('button',{name:'Confirmer la période locale'}).click();
   await row.getByText('Reprise confirmée',{exact:true}).waitFor();
  }
  const result=await owner.rpc('jc_list_subscriptions_v2',{p_query:'',p_status:'all',p_offset:0,p_customer:customer});assert.ifError(result.error);assert.equal(result.data.count,1);
  const sid=result.data.rows[0].id;
  const detail=await owner.rpc('jc_subscription_detail_v2',{p_subscription:sid,p_offset:0});assert.ifError(detail.error);assert.equal(detail.data.count,2);
  assert.equal(detail.data.periods[0].previous_period_id,detail.data.periods[1].id);
  await navigateModule(page,'Abonnements');
  const register=page.getByRole('region',{name:'Registre canonique V2'});
  await register.getByRole('button',{name:'Actualiser',exact:true}).click();
  await register.getByLabel('Rechercher un abonnement').fill(name);
  const card=register.locator('article.jc-subscription-card').filter({hasText:name});
  await card.getByText('Expire dans 2 jours',{exact:true}).waitFor();
  const renew=card.getByRole('button',{name:'Renouveler '+name+' — Service migration CI',exact:true});
  const mobileRenew=page.getByRole('dialog',{name:'Actions pour '+name,exact:true}).getByRole('button',{name:'Renouveler (dates personnalisées)',exact:true});
  const more=card.getByRole('button',{name:/^Autres actions pour /});
  if(width<=768){
   await more.click();
   await mobileRenew.click();
  }else await renew.click();
  await register.getByRole('button',{name:'Créer la nouvelle période'}).click();
  await card.getByText('Période prévue',{exact:true}).waitFor();
  assert.equal(await renew.count(),0);
  if(width<=768){
   await more.click();
   const menu=page.getByRole('dialog',{name:'Actions pour '+name,exact:true});
   await menu.waitFor();
   assert.equal(await mobileRenew.count(),0);
   await menu.getByRole('button',{name:'Consulter la fiche complète',exact:true}).click();
  }else await card.getByRole('button',{name:'Consulter la fiche'}).click();
  await register.getByRole('heading',{name:'Historique des périodes (3)',exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow at '+width);
  const after=await owner.rpc('jc_dashboard');assert.ifError(after.error);assert.equal(after.data.receivedAllTime,before.data.receivedAllTime);

  const detailRegion=register.getByRole('region',{name:'Fiche abonnement V2'});
  const renewed=await owner.rpc('jc_subscription_detail_v2',{p_subscription:sid,p_offset:0});
  assert.ifError(renewed.error);
  const latest=renewed.data.periods[0];
  assert.equal(latest.starts_on,date(2));
  assert.ok(latest.ends_on>date(2));
  assert.equal(latest.activation_state,'pending');
  const reminder=detailRegion.getByRole('button',{name:'Ajouter un rappel au calendrier'});
  assert.equal(await reminder.count(),0,'Do not export the superseded date or an unconfirmed period');
  const activePeriod=detailRegion.locator('article').filter({hasText:latest.starts_on+' — '+latest.ends_on});
  await activePeriod.getByRole('button',{name:'Activer cette période'}).click();
  await page.locator('dialog.jc-confirm-dialog[open]').getByRole('button',{name:'Confirmer l’activation',exact:true}).click();
  await reminder.waitFor();
  assert.equal(await reminder.count(),1);
  const downloadPromise=page.waitForEvent('download');
  await activePeriod.getByRole('button',{name:'Ajouter un rappel au calendrier'}).click();
  const download=await downloadPromise;assert.ok(download.suggestedFilename().startsWith('jc-echeance-'+latest.ends_on+'-'));
  assert.match(download.suggestedFilename(),/-\d{6}\.ics$/);
  const ics=await download.path();
  const calendar=(await import('node:fs/promises')).readFile;
  const text=(await calendar(ics,'utf8')).replace(/\r\n[ \t]/g,'');
  const title=name+' — Service migration CI';
  assert.equal(await activePeriod.locator('.jc-calendar-reminder strong').innerText(),title);
  assert.ok(text.includes('SUMMARY:'+title));
  assert.ok(text.includes('UID:jc-named-'));
  await activePeriod.locator('.jc-calendar-reminder summary').click();
  await activePeriod.getByRole('button',{name:'Copier le titre'}).waitFor();
  assert.ok(text.split('BEGIN:VALARM')[1].includes('DESCRIPTION:'+title));
  assert.ok(text.includes('DTSTART;VALUE=DATE:'+latest.ends_on.replaceAll('-','')));
  assert.match(text,/TRIGGER:-P3D/);
  assert.ok(!download.suggestedFilename().includes(name));
  assert.doesNotMatch(await detailRegion.innerText(), /règlement|paiement|remboursement|prix convenu|FCFA/i);
  assert.equal(await detailRegion.locator('input[type=number]').count(),0);
  console.log('Renouvellement sans règlement et rappel calendrier validés à '+width+'px');
  await detailRegion.getByRole('button',{name:'Fermer la fiche',exact:true}).click();
  await detailRegion.waitFor({state:'hidden'});
  if(width<=768){
   const dueShortcut=page.getByRole('button',{name:'Échéances',exact:true});
   await dueShortcut.click();
   assert.equal(await register.getByRole('combobox',{name:'Statut de l’abonnement',exact:true}).inputValue(),'due_soon');
   const nav=page.getByRole('navigation',{name:'Navigation rapide mobile'});
   const status=register.getByRole('combobox',{name:'Statut de l’abonnement',exact:true});
   await register.getByText('Alertes de cet appareil',{exact:true}).click();
   const namedToggle=register.getByRole('checkbox',{name:'Afficher le nom et l’offre dans les notifications'});
   await namedToggle.check();
   assert.equal(await page.evaluate(()=>localStorage.getItem('jc-v2-reminder-details')),'enabled');
   await namedToggle.uncheck();
   const shortcuts=register.getByRole('group',{name:'Filtres rapides des abonnements'});
   assert.deepEqual(await shortcuts.getByRole('button').allTextContents(),['Sous 7 jours','Expirés']);
   await shortcuts.getByRole('button',{name:'Expirés',exact:true}).click();
   assert.equal(await status.inputValue(),'expired');
   await page.getByRole('button',{name:'Échéances',exact:true,pressed:true}).waitFor();
   await shortcuts.getByRole('button',{name:'Sous 7 jours',exact:true}).click();
   await card.getByText('Période prévue',{exact:true}).waitFor();
   assert.equal(await status.inputValue(),'due_soon');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await status.selectOption('all');
   await nav.locator('button[aria-pressed="true"]').filter({hasText:'Abonnements'}).waitFor();
   await dueShortcut.click();
   assert.equal(await status.inputValue(),'due_soon');
   await page.setViewportSize({width:1440,height:900});
  }
  await navigateModule(page,"Échéances");
  const dashboard=page.getByRole('region',{name:'Tableau de bord des abonnements V2'});
  assert.equal(await page.locator('#jc-legacy-overview').count(),0);
  await dashboard.getByRole('heading',{name:'Suivi des accès'}).waitFor();
  const stats=await owner.rpc('jc_dashboard_v2');assert.ifError(stats.error);assert.ok(stats.data.counts.due_soon>=1);
  await dashboard.getByRole('heading',{name:'Rappels à traiter'}).waitFor();
  const activeCard=dashboard.locator('article.manager-card').filter({hasText:'Échéances sous 7 jours'});
  assert.equal(await activeCard.locator('strong').textContent(),stats.data.counts.due_soon.toLocaleString('fr-FR'));
  const totals=dashboard.getByRole('button',{name:/Abonnements actifs/});
  assert.equal(await totals.locator('strong').textContent(),stats.data.counts.active.toLocaleString('fr-FR'));
  await dashboard.getByText('Répartition des échéances sur 7 jours').click();
  const buckets=await dashboard.locator('.jc-v2-urgency-card strong').allTextContents();
  const upcoming=stats.data.upcoming;
  assert.deepEqual(buckets,[upcoming.within_one_day,upcoming.within_three_days-upcoming.within_one_day,
    upcoming.within_seven_days-upcoming.within_three_days].map(n=>n.toLocaleString('fr-FR')));
  const graph=dashboard.getByRole('group',{name:'Choisir un mois du bilan'});
  await graph.waitFor();
  assert.equal(await graph.getByRole('button').count(),6);
  const monthly=await owner.rpc('jc_customer_statistics_v2',{p_year:Number(stats.data.today.slice(0,4))});
  assert.ifError(monthly.error);
  const current=monthly.data.months.at(-1);
  assert.deepEqual(await dashboard.locator('.jc-activity-readout dd').allTextContents(),
    [current.new_customers,current.renewed,current.covered].map(n=>n.toLocaleString('fr-FR')));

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
  await page.evaluate(()=>localStorage.removeItem('jc-v2-reminder-last'));
  await dashboard.getByRole('checkbox',{name:'Afficher le nom et l’offre dans les notifications'}).check();
  await dashboard.getByRole('button',{name:'Activer les alertes de cet appareil',exact:true}).click();
  await page.waitForFunction(()=>window.__jcNotice.calls.length===2);
  const named=await page.evaluate(()=>window.__jcNotice.calls[1]);
  assert.equal(named.title,dueName+' — Service relance CI');
  assert.ok(!JSON.stringify(named).includes(handledName));
  assert.ok(!JSON.stringify(named).includes(name));
  assert.match(named.body,/Échéance le/);
  assert.ok(!JSON.stringify(named).includes('@'));
  await dashboard.getByRole('button',{name:'Désactiver les alertes de cet appareil'}).click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('jc-v2-reminder-details')),null);
  console.log('P2 simulated permission, privacy, daily deduplication and opt-out verified at '+width+'px');
  await dashboard.getByRole('button',{name:'Traiter les échéances'}).click();
  await register.getByRole('combobox',{name:'Statut de l’abonnement',exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'Registre canonique V2',exact:true}).count(),1,'Canonical register must not be duplicated after navigation');
  assert.equal(await register.getByRole('combobox',{name:'Statut de l’abonnement',exact:true}).count(),1,'Status filter must be unique');
  assert.equal(await register.getByRole('combobox',{name:'Statut de l’abonnement',exact:true}).inputValue(),'due_soon');
  await register.locator('article.jc-subscription-card').filter({hasText:name}).waitFor();
  await navigateModule(page,"Échéances");
  assert.equal(await page.getByRole('button',{name:'Finance'}).count(),0);
  await page.setViewportSize({width:768,height:900});
  await page.getByRole('heading',{name:'Abonnements',exact:true,level:1}).waitFor();
  assert.equal(new URL(page.url()).hash,'#abonnements');
  await navigateModule(page,'Bilan des abonnements');
  await graph.waitFor();
  for(const w of [320,390,768]){
   await page.setViewportSize({width:w,height:900});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Bilan à '+w);
   assert.ok(await graph.getByRole('button').evaluateAll(buttons=>buttons.every(b=>b.offsetWidth>=44&&b.offsetHeight>=44)));
  }
  await graph.getByRole('button').nth(4).click();
  await dashboard.getByRole('button',{name:'Voir les statistiques',exact:true}).click();
  const selectedMonth=monthly.data.months.at(-2).month;
  const selectMonth=page.getByRole('combobox',{name:'Mois',exact:true});
  await selectMonth.waitFor();
  assert.equal(await selectMonth.inputValue(),selectedMonth.slice(5));
  assert.equal(await page.getByRole('combobox',{name:'Année',exact:true}).inputValue(),selectedMonth.slice(0,4));
  await navigateModule(page,'Bilan des abonnements');
  await dashboard.getByRole('button',{name:/Débuts planifiés/}).click();
  const statusFilter=register.getByRole('combobox',{name:'Statut de l’abonnement',exact:true});
  await statusFilter.waitFor();
  assert.equal(await statusFilter.inputValue(),'planned');
  console.log('Bilan V6.4 · accès, échéances, six mois et filtre des débuts planifiés validés.');
  console.log('Dashboard and reminder filters validated at '+width+'px');
  assert.deepEqual(errors,[]);
  console.log('P0-D local import and renewal validated at '+width+'px');
  // Let the final resize finish loading the mobile register before closing its page.
  await register.getByText('Chargement du registre…').waitFor({state:'hidden'});
  await page.unrouteAll({behavior:'wait'});
  await page.close();
 }
}finally{await browser.close()}
