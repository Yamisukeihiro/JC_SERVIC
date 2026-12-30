// Disposable browser only. All Supabase calls and subscription actions are intercepted.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base='http://127.0.0.1:'+(process.env.JC_PUSH_TEST_PORT==='4175'?'4175':'4174'),api='https://iuhepuyfkplgznrqmxyn.supabase.co';
const today='2026-12-28';
const list={today,count:0,rows:[]};
const replies={
  token:{access_token:'test-only',refresh_token:'test',expires_in:3600,token_type:'bearer',user:{id:'test',email:'test@example.invalid'}},
  jc_my_role:'owner',jc_list_subscriptions_v2:list,jc_subscription_tracking_v2:list,
  jc_dashboard_v2:{today,counts:{total:0,customers:0,active:0,due_soon:0,expired:0,pending_activation:0,planned:0,other:0},
    upcoming:{within_one_day:0,within_three_days:0,within_seven_days:0}},
  jc_customers:[],jc_products:[],jc_prices:[],jc_subscriptions:[],
};
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  for(const width of [320,390,768,1440]) {
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(8000);
   const errors=[], actions=[];
   const supplier={account_key:'partage@example.invalid::netflix',email:'partage@example.invalid',
     service_family:'Netflix',expires_on:'2026-12-31',days_left:3,committed_count:0};
   let settings={active:false,start_days:null,supplier_days:null,key:'B'+'A'.repeat(86),days:null,hour:null};
   page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(()=>{
     window.testDevice={sub:null,answer:'denied',permission:'default',requests:0};
     const state=window.testDevice;
     class Notice {
       static get permission(){return state.permission}
       static requestPermission(){state.requests++;state.permission=state.answer;return Promise.resolve(state.permission);}
     }
     Object.defineProperty(window,'Notification',{value:Notice});
     Object.defineProperty(window,'PushManager',{value:class {}});
     const reg={scope:location.origin+'/manager/',active:{},pushManager:{
       getSubscription:async()=>state.sub,
       subscribe:async opt=>{
         if(!opt.userVisibleOnly||opt.applicationServerKey.length!==65)throw Error('invalid parameters');
         return state.sub={endpoint:'https://fcm.googleapis.com/fcm/send/'+'A'.repeat(44),
           unsubscribe:async()=>{state.sub=null;return true;}};
       }
     }};
     Object.defineProperty(navigator,'serviceWorker',{value:{
       getRegistration:async()=>reg,
       register:async(path,opts)=>{if(opts.scope!=='/manager/'||path!=='/manager/reminders-sw.js')throw Error();return reg;},
     }});
   });
   await page.route('**/*',async route=>{
     const req=route.request(),url=new URL(req.url());
     if(url.origin===base)return route.continue();
     if(url.origin!==api)return route.abort();
     const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
     if(req.method()==='OPTIONS')return route.fulfill({headers,status:204});
     const key=url.pathname.split('/').pop();
     if(key==='jc_subscription_tracking_v2' && req.postDataJSON().p_view==='followups'){
       return route.fulfill({headers,json:{today,count:1,rows:[{
         id:'scheduled',customer_id:'one',customer_name:'Fiche de test',status:'planned',state:'open',
         historical_label:'Offre exemple',starts_on:'2026-12-29',ends_on:'2027-01-29',period_id:'period',
       }]}});
     }
     if(key==='jc_list_email_accounts_v2')return route.fulfill({headers,json:[
       {...supplier,id:'a',status:'reserve',supplier_expires_on:supplier.expires_on,capacity:5,monthly_cost_xof:null,notes:''},
       {...supplier,id:'b',account_key:'partage@example.invalid::spotify',service_family:'Spotify',status:'reserve',
         supplier_expires_on:'2027-02-01',capacity:6,monthly_cost_xof:null,notes:''},
     ]});
     if(key==='jc_push_device_v2'||key==='jc_push_device_v3'){
       const body=req.postDataJSON(); actions.push(body.p_action);
       if(body.p_action==='suppliers')return route.fulfill({headers,json:settings.active&&settings.supplier_days?.includes(3)?[supplier]:[]});
       if(body.p_action==='starts')return route.fulfill({headers,json:settings.active&&settings.start_days?.includes(1)
         ? [{subscription_id:'scheduled',period_id:'period',starts_on:'2026-12-29',activation_state:'pending'}]:[]});
       if(body.p_action==='save')settings={...settings,active:true,hour:body.p_hour,days:body.p_days,start_days:body.p_start_days,supplier_days:body.p_supplier_days};
       if(body.p_action==='remove')settings={...settings,active:false};
       return route.fulfill({headers,json:settings});
     }
     return route.fulfill({headers,json:replies[key]??[]});
   });
   await page.goto(base+'/manager/');
   await page.getByLabel('Adresse e-mail').fill('test@example.invalid');
   await page.getByLabel('Mot de passe').fill('test-only-invalid');
   await page.getByRole('button',{name:'Se connecter'}).click();
   if(width<=768){
     await page.getByRole('navigation',{name:'Navigation rapide mobile'}).getByRole('button',{name:'Échéances',exact:true}).click();
     await page.getByText('Alertes de cet appareil',{exact:true}).click();
   }
   const box=page.locator('.jc-push-settings');
   await box.locator('summary').click();
   const btn=name=>box.getByRole('button',{name,exact:true});
   const enable=btn('Activer les rappels automatiques');
   await enable.waitFor();
   const starts=box.getByRole('group',{name:'Début planifié',exact:true});
   const ends=box.getByRole('group',{name:'Expiration',exact:true});
   const suppliers=box.getByRole('group',{name:'Expiration fournisseur',exact:true});
   assert.equal(await suppliers.getByRole('checkbox').count(),4);
   assert.equal(await suppliers.locator('input:checked').count(),0);
   for(const group of [starts,ends]){
     assert.ok(await group.getByLabel('Le jour même').isChecked());
     assert.ok(await group.getByLabel('La veille').isChecked());
     assert.equal(await group.getByLabel('3 jours avant').isChecked(),group===ends);
   }
   assert.equal(await box.getByRole('combobox').inputValue(),'8');
   assert.equal(await page.evaluate(()=>window.testDevice.requests),0);
   await enable.click();
   await box.getByText(/Autorisation non accordée/).waitFor();
   assert.ok(!actions.includes('save'));
   await page.evaluate(()=>{window.testDevice.answer='granted';});
   for(const checkbox of await box.getByRole('checkbox').all())await checkbox.uncheck();
   assert.ok(await enable.isDisabled());
   await starts.getByLabel('7 jours avant').check();
   await starts.getByLabel('La veille').check();
   await box.getByRole('combobox').selectOption('13');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+width);
   await enable.click();
   await btn('Tester sur cet appareil').waitFor();
   assert.deepEqual(settings.supplier_days,[]);
   assert.deepEqual(settings.start_days,[7,1]);assert.deepEqual(settings.days,[]);assert.equal(settings.hour,13);
   assert.equal(await page.locator('.jc-opening-alerts').count(),0);
   await btn('Tester sur cet appareil').click();
   await box.getByText(/Essai demandé/).waitFor();
   await ends.getByLabel('Le jour même').check();
   await suppliers.getByLabel('3 jours avant').check();
   await box.getByRole('combobox').selectOption('9');
   await btn('Enregistrer les horaires').click();
   await box.getByText('Horaires enregistrés.').waitFor();
   assert.equal(settings.hour,9);
   assert.deepEqual(settings.supplier_days,[3]);
   assert.deepEqual(settings.days,[0]);assert.deepEqual(settings.start_days,[7,1]);
   await page.evaluate(()=>{location.hash='#relances';});
   const planned=page.getByRole('region',{name:'Débuts planifiés'});
   await planned.getByText('Fiche de test · Offre exemple').waitFor();
   await planned.getByText('Demain · À activer').waitFor();
   await planned.getByRole('button',{name:'Fiche',exact:true}).waitFor();
   assert.equal(await planned.getByRole('link').count(),0);
   assert.equal(await page.locator('.jc-followup-wa-btn').count(),0);
   const alerts=page.getByRole('region',{name:'Échéances fournisseurs'});
   await alerts.getByText('Netflix · partage@example.invalid').waitFor();
   await alerts.getByText(/Expire dans 3 jours/).waitFor();
   assert.equal(await alerts.getByRole('link').count(),0);
   assert.ok(!page.url().includes('partage'));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'planned overflow '+width);
   await alerts.getByRole('button',{name:'Gérer Netflix sur partage@example.invalid'}).click();
   const accounts=page.locator('.jc-shared-account-list');
   await accounts.getByRole('button',{name:'Modifier partage@example.invalid',exact:true}).waitFor();
   assert.equal(await accounts.locator('article').count(),1);
   assert.ok(!(await accounts.innerText()).includes('Spotify'));
   assert.ok(!page.url().includes('partage'));
   await page.getByRole('button',{name:'Retour aux rappels'}).click();
   await alerts.waitFor();
   await planned.waitFor();
   await page.evaluate(()=>{location.hash='#overview';});
   await planned.waitFor({state:'detached'});
   if(width<=768){
     await page.getByRole('navigation',{name:'Navigation rapide mobile'}).getByRole('button',{name:'Échéances',exact:true}).click();
     await page.getByText('Alertes de cet appareil',{exact:true}).click();
   }
   await box.locator('summary').filter({hasText:'activés'}).waitFor();
   const loadedSchedules=actions.filter(a=>a==='status').length;
   await box.locator('summary').click();
   await btn('Désactiver les rappels automatiques').waitFor();
   await btn('Enregistrer les horaires').waitFor();
   assert.ok(await starts.getByLabel('La veille').isChecked());
   assert.ok(!await starts.getByLabel('Le jour même').isChecked());
   assert.ok(await ends.getByLabel('Le jour même').isChecked());
   assert.ok(await suppliers.getByLabel('3 jours avant').isChecked());
   assert.equal(await box.getByRole('checkbox').count(),12);
   for(const checkbox of await box.getByRole('checkbox').all())await checkbox.uncheck();
   assert.equal(actions.filter(a=>a==='status').length,loadedSchedules,'reopening must not reload over edits');
   assert.equal(await box.locator('input:checked').count(),0);
   await box.getByRole('button',{name:'Enregistrer les horaires',exact:true,disabled:true}).waitFor();
   assert.ok(await btn('Enregistrer les horaires').isDisabled());
   await suppliers.getByLabel('La veille').check();
   await btn('Enregistrer les horaires').click();
   await box.getByText('Horaires enregistrés.').waitFor();
   assert.deepEqual(settings.supplier_days,[1]);
   assert.deepEqual(settings.days,[]);assert.deepEqual(settings.start_days,[]);
   await btn('Désactiver les rappels automatiques').click();
   await enable.waitFor();
   assert.ok(await page.evaluate(()=>!window.testDevice.sub));
   assert.deepEqual(actions.filter(a=>a!=='status'&&a!=='suppliers'),['save','test','save','starts','starts','save','remove']);
   assert.equal(actions.filter(a=>a==='suppliers').length,2);
   assert.equal(await suppliers.locator('input:checked').count(),0);
   await page.evaluate(()=>{location.hash='#relances';});
   await page.getByRole('heading',{name:'Relances WhatsApp du jour'}).waitFor();
   assert.deepEqual(errors,[]);
   await page.close();
   console.log('Push opt-in, three schedules, planned start, supplier link, test and opt-out verified at '+width+'px.');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
