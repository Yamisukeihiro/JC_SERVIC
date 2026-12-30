// Disposable browser only. All Supabase calls and subscription actions are intercepted.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const base='http://127.0.0.1:4175',api='https://iuhepuyfkplgznrqmxyn.supabase.co';
const today='2026-12-28';
const list={today,count:0,rows:[]};
const replies={
  token:{access_token:'test-only',refresh_token:'test',expires_in:3600,token_type:'bearer',user:{id:'test',email:'test@example.invalid'}},
  jc_my_role:'owner',jc_list_subscriptions_v2:list,jc_subscription_tracking_v2:list,
  jc_dashboard_v2:{today,counts:{total:0,customers:0,active:0,due_soon:0,expired:0,pending_activation:0,planned:0,other:0},
    upcoming:{within_one_day:0,within_three_days:0,within_seven_days:0}},
  jc_customers:[],jc_products:[{id:'netflix',name:'Netflix Premium UHD 4K'}],
  jc_prices:[{product_id:'netflix',duration:'1 mois',months:1,unit_price:3000}],jc_subscriptions:[],
};

const { headers: rules } = require('../vercel.json');
const policy = source => rules.find(r=>r.source===source).headers.find(h=>h.key==='Content-Security-Policy').value;
const worker = '/manager/ocr/v7/worker.min.js';
const customer = {id:'client-test',name:'Awa Test',phone:'+22670000000'};
const button = (root,name) => root.getByRole('button',{name,exact:true});

async function picture(browser, lines, dark, format) {
  const photo = await browser.newPage({viewport:{width:800,height:510}});
  await photo.setContent('<style>body{margin:40px;font:36px/1.57 Arial,sans-serif;white-space:pre;background:'+
    (dark?'#161619;color:white':'white;color:#202020')+'}</style><body></body>');
  await photo.evaluate(text => {document.body.textContent=text;},lines.join('\n'));
  const png=await photo.screenshot();
  const mimeType='image/'+format;
  const buffer=format==='png' ? png : Buffer.from(await photo.evaluate(async ({src,mimeType})=>{
    const img=new Image();
    img.src='data:image/png;base64,'+src;
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=img.width;
    canvas.height=img.height;
    canvas.getContext('2d').drawImage(img,0,0);
    return canvas.toDataURL(mimeType,0.93).split(',')[1];
  },{src:png.toString('base64'),mimeType}),'base64');
  await photo.close();
  return {name:'capture.'+format,mimeType,buffer};
}

(async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    for(const width of [320,390,1440]){
      const file=await picture(browser,['Client : Awa Test','Téléphone : +226 70 00 00 00','Netflix Premium',
        'Début : 31/01/2027','Durée : 1 mois','Montant : 3 500 FCFA','Mot de passe : SECRET-TEST'],width===390,width===390?'webp':width===1440?'jpeg':'png');
      const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
      page.setDefaultTimeout(12000);
      const errors=[], writes=[], requests=[], resources=[], queries=[];
      const contacts=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.context().route('**/*',async route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin===base){
          if(request.method()!=='GET') writes.push(request.method());
          if(url.pathname.startsWith('/manager/ocr/'))resources.push(url.pathname);
          if(url.pathname===worker || request.resourceType()==='document'){
            const response=await route.fetch();
            return route.fulfill({response,headers:{...response.headers(),
              'content-security-policy':policy(url.pathname===worker ? worker : '/(.*)')}});
          }
          return route.continue();
        }
        if(url.origin!==api){
          if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))requests.push(url.hostname);
          return route.abort();
        }
        const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
        if(request.method()==='OPTIONS')return route.fulfill({headers,status:204});
        const rpc=url.pathname.split('/').pop(),body=request.postData()?request.postDataJSON():{};
        let json=replies[rpc]??[];
        if(rpc==='jc_create_customer_v2' || rpc==='jc_update_customer_v2'){
          writes.push(body);
          json=body.p_id;
        }else if(rpc==='jc_submit_operation'){
          writes.push(body);
          contacts.push({...body.p_payload,id:'test-client',archived_at:null});
          json={};
        }else if(rpc==='jc_customers'){
          json=url.searchParams.has('id') ? contacts[0] : contacts;
          headers['content-range']='0-0/'+contacts.length;
        }else if(rpc==='jc_find_customers_v2'){
          queries.push(body.p_query);
          json=[customer];
        }else if(rpc==='jc_list_subscriptions_v2' && body.p_customer){
          json={...list,count:1,rows:[{id:'sub-test',historical_label:'Netflix',product_id:null,status:'active'}]};
        }else if(rpc==='jc_subscription_detail_v2'){
          json={id:'sub-test',count:1,periods:[{id:'period-test',activation_state:'activated',starts_on:'2027-01-30',ends_on:'2027-02-02'}]};
        }else if(rpc==='jc_create_subscription_v2'){
          writes.push(body);
          json=body.p_id;
        }else if(/^(jc_(create|save|edit|set|activate|delete)|storage)/.test(rpc)) writes.push(rpc);
        return route.fulfill({headers,json});
      });

      await page.goto(base+'/manager/#abonnements');
      await page.getByLabel('Adresse e-mail').fill('test@example.invalid');
      await page.getByLabel('Mot de passe').fill('test-only-invalid');
      await button(page,'Se connecter').click();
      const panel=page.getByRole('region',{name:'Registre canonique V2'});
      await button(panel,'Nouvel abonnement').click();
      const form=panel.locator('#jc-v2-form'), capture=form.getByLabel('Choisir une capture');
      const apply=button(form,'Préremplir le formulaire'), save=button(form,'Enregistrer l’abonnement');
      const checkOverflow=async()=>assert.ok(await form.evaluate(el=>el.scrollWidth<=el.clientWidth+1 &&
          document.documentElement.scrollWidth<=innerWidth+1),'débordement '+width);
      await button(form,'Importer une capture').waitFor();
      await checkOverflow();
      assert.deepEqual(resources,[]);
      await capture.setInputFiles({name:'faux.png',mimeType:'image/png',buffer:Buffer.from('erreur')});
      await form.getByText(/Fichier illisible/).waitFor();
      assert.deepEqual(resources,[]);
      if(width===320){
        const service=form.getByLabel('Service ou formule',{exact:true});
        await service.fill('Service saisi à la main');
        await capture.setInputFiles(file);
        await button(form,'Arrêter la lecture').click();
        assert.equal(await service.inputValue(),'Service saisi à la main');
        assert.equal(await save.count(),1);
        assert.deepEqual(writes,[]);
      }
      await capture.setInputFiles(file);
      await apply.waitFor({timeout:35000});
      await checkOverflow();
      assert.ok(resources.includes(worker));
      assert.ok(resources.some(x=>x.endsWith('fra.traineddata.gz')));
      assert.ok(resources.some(x=>x.endsWith('lstm.wasm.js')));
      assert.equal(await capture.evaluate(el=>el.files.length),0);
      assert.equal(await save.count(),0);
      if(width===390){
        await button(form,'Ignorer la capture').click();
        assert.equal(await form.getByLabel('Service ou formule',{exact:true}).inputValue(),'');
        assert.equal(await form.locator('#jc-v2-product').inputValue(),'');
        await capture.setInputFiles(file);
        await apply.waitFor({timeout:35000});
      }
      assert.ok(!queries.some(Boolean));
      assert.deepEqual(writes,[]);
      assert.ok(!(await form.innerText()).includes('SECRET-TEST'));
      await form.getByText(/Montant différent/).waitFor();
      await apply.click();
      await form.locator('#jc-v2-customer:not([disabled])').waitFor();
      assert.equal(await form.locator('#jc-v2-product').inputValue(),'netflix');
      assert.equal(await form.locator('#jc-v2-formula').inputValue(),'1 mois');
      assert.equal(await form.getByLabel('Date de début').inputValue(),'2027-01-31');
      assert.equal(await form.getByLabel('Rechercher un client').inputValue(),customer.phone);
      assert.equal(await form.locator('#jc-v2-customer').inputValue(),'');
      assert.ok(await save.isDisabled());
      await form.getByLabel('Nouveau client',{exact:true}).check();
      assert.equal(await form.getByLabel('Nom du client').inputValue(),customer.name);
      const phone=form.locator('input[type="tel"]');
      await phone.fill('+226 70  00\u00a000\u202f00');
      await button(form,'Utiliser Awa Test +22670000000').click();
      await form.getByText(/Doublon possible/).waitFor();
      await checkOverflow();
      assert.ok(await save.isDisabled());
      await form.getByLabel(/J’ai vérifié les alertes/).check();
      assert.ok(await save.isEnabled());
      await form.getByLabel('Date de début').fill('2027-03-31');
      assert.ok(await save.isDisabled());
      await form.getByLabel(/J’ai vérifié le client/).check();
      assert.deepEqual(writes,[]);
      await save.click();
      await form.waitFor({state:'hidden'});
      assert.equal(writes.length,1);
      assert.equal(writes[0].p_customer,customer.id);
      assert.equal(writes[0].p_start,'2027-03-31');
      assert.equal(writes[0].p_end,'2027-04-30');
      assert.equal(writes[0].p_expected_price,3000);
      assert.equal(writes[0].p_note,'');
      assert.equal(writes[0].p_email,'');
      if(width===390){
        await button(panel,'Nouvel abonnement').click();
        await form.getByLabel('Nouveau client',{exact:true}).check();
        await form.getByLabel('Nom du client').fill('Client Test');
        await form.getByLabel('Service ou formule',{exact:true}).fill('Offre Test');
        await phone.fill('+226 70 00 00 00 12345');
        assert.ok(!(await phone.evaluate(el=>el.checkValidity())));
        await save.click();
        assert.equal(writes.length,1);
        const spaced=' +226  70 00\u00a000\u202f01 ';
        await phone.fill(spaced);
        assert.equal(await phone.inputValue(),spaced);
        await save.click();
        await form.waitFor({state:'hidden'});
        assert.equal(writes[1].p_phone,'+22670000001');
        assert.equal(writes[2].p_customer,writes[1].p_id);

        await button(page.getByRole('navigation',{name:'Navigation rapide mobile'}),'Clients').click();
        await button(page,'Création rapide').click();
        await page.getByRole('dialog',{name:'Création rapide'}).getByRole('button',{name:/^Nouveau client/}).click();
        await page.getByPlaceholder('Ex. Ouédraogo',{exact:true}).fill('Test Contact');
        const tel=page.getByLabel('Téléphone international',{exact:true});
        await tel.fill('  ');
        assert.ok(!(await tel.evaluate(el=>el.checkValidity())));
        await tel.fill('+226 70 00 00 02');
        await button(page,'Enregistrer le client').click();
        const card=page.locator('.jc-table-row').filter({hasText:'Test Contact'});
        await card.getByText('+22670000002',{exact:true}).waitFor();
        assert.equal(writes[3].p_payload.phone,'+22670000002');
        assert.equal(await card.locator('a[href^="https://wa.me/"]').getAttribute('href'),'https://wa.me/22670000002');
        await button(card,width<=768?'Test Contact':'Consulter la fiche').click();
        await button(page,'Modifier les coordonnées').click();
        const edit=page.locator('.jc-client-edit-form');
        await edit.getByLabel('Téléphone international').fill('+1 23 45 67 89 01 23 45');
        await button(edit,'Enregistrer').click();
        await page.getByText('Coordonnées du client enregistrées.').waitFor();
        assert.equal(writes[4].p_phone,'+123456789012345');
        await button(page,'Fermer la fiche').click();
        await button(page,'Création rapide').click();
        await page.getByRole('dialog',{name:'Création rapide'}).getByRole('button',{name:/^Nouveau client/}).click();
        await page.getByPlaceholder('Ex. Ouédraogo',{exact:true}).fill('Autre contact');
        await tel.fill('70 00 00 03');
        const shortcut=button(page,'Enregistrer + abonnement');
        assert.ok(await shortcut.isDisabled());
        await button(page,'Ajouter l’indicatif +226').click();
        assert.equal(await tel.inputValue(),'+226 70 00 00 03');
        await shortcut.click();
        await form.locator('.jc-preselected-client-banner').getByText('Autre contact').waitFor();
        assert.equal(writes[5].p_phone,'+22670000003');
        assert.equal(await form.locator('#jc-v2-customer').inputValue(),writes[5].p_id);
        console.log('Téléphone espacé · ajout client, abonnement, indicatif +226, modification et WhatsApp OK');
      }
      assert.deepEqual(requests,[]);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('Capture locale, doublon et validation de la fiche OK · '+width+' px');
    }
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
