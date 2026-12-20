const assert=require('node:assert/strict');
const {chromium}=require('playwright');
module.exports=async function checkDirectBrowser({localOrigin}){
 assert.equal(localOrigin,'http://127.0.0.1:54321');
 const uiOrigin='http://127.0.0.1:4173',projectOrigin='https://iuhepuyfkplgznrqmxyn.supabase.co';
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  const attempts=[];
  page.on('request',req=>{
   if (/\/rpc\/[^/]*(?:direct|payment|proof)/.test(req.url())) attempts.push(new URL(req.url()).pathname);
  });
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
  const link=cart.getByRole('link',{name:'Continuer sur WhatsApp'});
  await link.waitFor();
  assert.equal(await cart.locator('input[type=file],input[type=radio],input[type=tel]').count(),0);
  assert.doesNotMatch(await cart.innerText(),/paiement|Mobile Money|justificatif/i);
  const order=new URL(await link.getAttribute('href'));
  assert.equal(order.origin+order.pathname,'https://wa.me/22660084067');
  assert.match(order.searchParams.get('text'),/Netflix/);
  const oldToken='b'.repeat(64);
  await page.evaluate(t=>{for(const k of ['jc-checkout-last-confirmed-v1','jc-checkout-resume-v1'])sessionStorage.setItem(k,t)},oldToken);
  await page.goto(uiOrigin+'/?paiement=1#'+oldToken);
  await page.getByRole('heading',{name:'Ce lien n’est plus actif'}).waitFor();
  assert.equal(page.url(),uiOrigin+'/');
  assert.equal(await page.locator('input, form').count(),0);
  assert.ok(!await page.evaluate(t=>JSON.stringify(sessionStorage).includes(t),oldToken));
  const contact=new URL(await page.getByRole('link',{name:/Contacter JC Services/}).getAttribute('href'));
  assert.equal(contact.origin+contact.pathname,'https://wa.me/22660084067');
  assert.ok(!contact.href.includes(oldToken));
  assert.deepEqual(attempts,[]);
  assert.deepEqual(errors,[]);
 }finally{await browser.close()}
};
