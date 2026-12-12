const assert=require('node:assert/strict');
const {chromium}=require('playwright');
module.exports=async function checkDirectBrowser({email,password,localOrigin,reference}){
 assert.equal(localOrigin,'http://127.0.0.1:54321');
 const uiOrigin='http://127.0.0.1:4173',projectOrigin='https://iuhepuyfkplgznrqmxyn.supabase.co';
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin===uiOrigin||url.protocol==='data:')return route.continue();
   if(url.origin!==projectOrigin)return route.abort();
   return route.fulfill({response:await route.fetch({url:localOrigin+url.pathname+url.search,maxRedirects:0})});
  });
  await page.goto(uiOrigin);
  await page.getByRole('button',{name:'Découvrir Netflix',exact:true}).click();
  await page.locator('dialog[aria-labelledby="product-title"]').getByRole('button',{name:'Ajouter au panier'}).click();
  const cart=page.locator('dialog[aria-labelledby="cart-title"]');
  await cart.getByText(/Paiement direct disponible/).waitFor();
  const pay=cart.getByRole('button',{name:'Payer directement',exact:true});
  assert.ok(await pay.isDisabled());
  await cart.getByRole('radio',{name:/Orange Money/}).check();
  await cart.getByLabel('Nom',{exact:true}).fill('Client navigateur CI');
  await cart.getByLabel('Contact WhatsApp',{exact:true}).fill('70 00 00 16');
  assert.ok(await pay.isEnabled());
  await pay.click();
  await page.getByRole('heading',{name:'1. Payer par Orange Money'}).waitFor();assert.equal(await page.locator('.jc-payment-progress .is-done').count(),1);
  assert.ok(await page.getByText('+22670000014',{exact:true}).isVisible());
  assert.ok(await page.getByText('Compte CI fictif',{exact:true}).isVisible());
  assert.match(new URL(page.url()).hash,/^#[a-f0-9]{64}$/);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('jc-checkout-last-confirmed-v1')),new URL(page.url()).hash.slice(1),'Confirmed payment link must be resumable in this tab');
  await page.reload();
  await page.getByRole('heading',{name:'1. Payer par Orange Money'}).waitFor();
  await page.getByLabel('Référence de transaction').fill(reference);
  await page.getByLabel('Capture PNG ou JPEG (512 Ko maximum)').setInputFiles({name:'preuve-ci.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9ZkAAAAASUVORK5CYII=','base64')});
  const submit=page.getByRole('button',{name:'Transmettre le justificatif'});
  assert.ok(await submit.isDisabled());
  await page.getByRole('checkbox').check();await submit.click();
  await page.getByText(/Justificatif reçu. En attente/).waitFor();assert.equal(await page.locator('.jc-payment-progress .is-done').count(),2);
  const wa=page.getByRole('link',{name:'3. Contacter JC Services sur WhatsApp'});
  const url=new URL(await wa.getAttribute('href'));assert.equal(url.hostname,'wa.me');assert.equal(url.pathname,'/22660084067');assert.match(url.searchParams.get('text'),/justificatif déposé/);assert.ok(!url.searchParams.get('text').includes(new URL(page.url()).hash.slice(1)));
  const customerPage=page.url();
  await page.reload();await page.getByText(/Justificatif reçu. En attente/).waitFor();
  await page.goto(uiOrigin+'/manager/');
  await page.getByLabel('Adresse e-mail').fill(email);await page.getByLabel('Mot de passe').fill(password);await page.getByRole('button',{name:'Se connecter',exact:true}).click();
  await openModule(page,'Justificatifs');
  const row=page.locator('.manager-list article').filter({hasText:reference});
  await row.waitFor();
  assert.match(await row.textContent(),/Déclaré, à vérifier/);
  const [download]=await Promise.all([page.waitForEvent('download'),row.getByRole('button',{name:'Télécharger le justificatif'}).click()]);assert.match(download.suggestedFilename(),/^justificatif-.*\.png$/);
  await row.getByRole('button',{name:'Vérifier le règlement'}).click();
  await row.getByLabel('Référence constatée dans le compte').fill(reference);
  assert.ok(await row.getByRole('button',{name:'Valider et créer la commande'}).isDisabled());
  await row.getByRole('checkbox').check();await row.getByRole('button',{name:'Valider et créer la commande'}).click();
  await row.getByText(/Règlement vérifié · commande/).waitFor();
  await page.goto(customerPage);await page.getByText('Règlement vérifié par JC Services.',{exact:true}).waitFor();assert.equal(await page.locator('.jc-payment-progress .is-done').count(),3);
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
};

// Open the same grouped navigation on mobile and desktop before selecting a module.
async function openNavigation(page){
 const menu=page.getByRole('button',{name:'Menu de navigation',exact:true});
 await page.locator('#manager-modules').waitFor({state:'attached'});
 if(await menu.isVisible()&&await menu.getAttribute('aria-expanded')!=='true')await menu.click();
 const nav=page.getByRole('navigation',{name:'Modules administratifs'});
 await nav.waitFor({state:'visible'});
 return nav;
}
async function openModule(page,name){
 const nav=await openNavigation(page);
 await nav.getByRole('button',{name,exact:true}).click();
}
